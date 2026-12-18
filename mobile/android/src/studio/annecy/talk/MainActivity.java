package studio.annecy.talk;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public final class MainActivity extends Activity {
    private static final int PICK = 10, SAVE = 11;
    private static final String HOME = "https://connect.annecy.invalid/";
    private WebView web;
    private volatile Team team;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> chooser;
    private String transfer;
    private int sequence;
    private final ExecutorService io = Executors.newFixedThreadPool(2);

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("annecy", MODE_PRIVATE);
        web = new WebView(this);
        FrameLayout frame = new FrameLayout(this);
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        frame.setBackgroundColor(Color.WHITE);
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
            getWindow().getInsetsController().setSystemBarsAppearance(24,24);
        }
        WebSettings options = web.getSettings();
        options.setJavaScriptEnabled(true);
        options.setDomStorageEnabled(true);
        options.setAllowContentAccess(false);
        options.setAllowFileAccess(false);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        options.setUserAgentString(options.getUserAgentString()+" AnnecyMobile/1.0");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (team == null || !team.owns(w.getUrl()) || chooser != null) return false;
                chooser = cb;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(pick,PICK); }
                catch (ActivityNotFoundException e) { chooser=null; cb.onReceiveValue(null); }
                return true;
            }
        });
        web.setDownloadListener((url,agent,header,mime,length) -> {
            if (team==null || !team.owns(url) || transfer!=null || !Uri.parse(url).getPath().matches("/(file|shared)/[a-zA-Z0-9_-]+")) {
                notice("이 링크는 앱에서 저장할 수 없습니다."); return;
            }
            transfer = url;
            // WebView may omit Content-Disposition entirely for anchors with a download attribute.
            String query="Array.from(document.querySelectorAll('a[download]')).find(a=>a.href==="+
                JSONObject.quote(url)+")?.download || ''";
            web.evaluateJavascript(query, value -> {
                if (!url.equals(transfer) || isDestroyed()) return;
                if (team==null || !team.owns(url)) { transfer=null; return; }
                String name="";
                try {
                    Object result=new org.json.JSONTokener(value).nextValue();
                    if(result instanceof String)name=(String)result;
                } catch(Exception ignored) {}
                String key = "filename*=UTF-8''";
                if (name.isEmpty() && header!=null && header.contains(key))
                    name=Uri.decode(header.substring(header.indexOf(key)+key.length()).split(";",2)[0]);
                if (name.isEmpty()) name=URLUtil.guessFileName(url,header,mime);
                name=name.replaceAll("[/\\\\\\p{Cntrl}\\u202a-\\u202e\\u2066-\\u2069]","_").trim();
                if(name.isEmpty() || ".".equals(name) || "..".equals(name)) name="Annecy-Talk";
                try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,name),SAVE); }
                catch (ActivityNotFoundException e) { transfer=null;notice("저장할 앱을 찾지 못했습니다."); }
            });
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest req) {
                if (!req.isForMainFrame()) return true;
                Uri u=req.getUrl();
                if ("annecy-connect".equals(u.getScheme())) {
                    if (team==null && "open".equals(u.getHost())) connect(u.getQueryParameter("link"),false);
                    else if (team!=null && "settings".equals(u.getHost())) settings();
                    return true;
                }
                if (team!=null && team.owns(u.toString())) return false;
                if (("https".equals(u.getScheme()) || "http".equals(u.getScheme())) && req.hasGesture())
                    new AlertDialog.Builder(MainActivity.this).setTitle("브라우저에서 열까요?").setMessage(u.getHost())
                        .setNegativeButton("취소",null).setPositiveButton("열기",(d,k)->{
                            try {startActivity(new Intent(Intent.ACTION_VIEW,u));}
                            catch (ActivityNotFoundException ex){notice("브라우저를 찾을 수 없습니다.");}
                        }).show();
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req) {
                String u=req.getUrl().toString();
                if (u.startsWith("http://") && (team==null || !team.owns(u)))
                    return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
                return null;
            }
            @Override public void onReceivedError(WebView w, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame() && team!=null && team.owns(req.getUrl().toString())) home("팀에 연결하지 못했습니다. 주소와 네트워크를 확인하세요.");
            }
            @Override public void onPageFinished(WebView w,String url) {
                if (team==null || !team.owns(url)) return;
                prefs.edit().putString("origin",team.origin).apply();
                CookieManager.getInstance().flush();
                web.clearHistory();
                String code = "if(!window.AnnecyMobile){const sheet=document.createElement('style');sheet.textContent="+
                    JSONObject.quote(asset("mobile.css"))+";document.head.append(sheet);"+asset("mobile.js")+"\n}";
                web.evaluateJavascript(code,null);
            }
        });
        String remembered=prefs.getString("origin","");
        if (remembered.startsWith("https://")) connect(remembered,true); else home("");
    }

    private String asset(String name) {
        try (InputStream stream=getAssets().open(name); ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
            byte[] buf=new byte[16384];
            for(int n;(n=stream.read(buf))!=-1;) bytes.write(buf,0,n);
            return bytes.toString("UTF-8");
        } catch (IOException e) {throw new IllegalStateException(e);}
    }
    private void home(String error) {
        sequence++;
        team=null;
        String page=asset("connect.html").replace("LOGO_PNG",android.util.Base64.encodeToString(readLogo(),android.util.Base64.NO_WRAP))
            .replace("SAVED_ORIGIN",prefs.getString("origin","")).replace("id=\"error\"></p>","id=\"error\">"+error+"</p>");
        web.loadDataWithBaseURL(HOME,page,"text/html","UTF-8",null);
        web.clearHistory();
    }
    private byte[] readLogo() {
        try (InputStream stream=getResources().openRawResource(getApplicationInfo().icon);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];for(int n;(n=stream.read(buf))!=-1;)bytes.write(buf,0,n);return bytes.toByteArray();
        }catch(IOException e){throw new IllegalStateException(e);}
    }
    private void connect(String value,boolean known) {
        final Team next;
        try { next=new Team(value); } catch (RuntimeException e) {home("HTTPS 팀 주소 또는 내부 IP의 초대 링크를 확인하세요.");return;}
        if (!known && next.insecure) {
            new AlertDialog.Builder(this).setTitle("사내망 연결").setMessage(next.origin+"\n암호화되지 않은 연결입니다. 신뢰하는 Wi-Fi에서만 계속하세요.")
                .setNegativeButton("취소",null).setPositiveButton("연결",(d,k)->connect(next.link,true)).show();return;
        }
        int id=++sequence;
        web.evaluateJavascript("if(typeof message==='function')message('팀 주소 확인 중…')",null);
        io.execute(()->{
            boolean valid=false;
            try {
                HttpURLConnection c=open(next.origin+"/version");
                try(InputStream stream=c.getInputStream()){
                    byte[] b=new byte[4097];int n=0;
                    for(int k;n<b.length && (k=stream.read(b,n,b.length-n))!=-1;)n+=k;
                    JSONObject v=new JSONObject(new String(b,0,n,StandardCharsets.UTF_8));
                    valid=c.getResponseCode()==200 && n<4097 && v.getString("running").matches("[0-9a-f]{14}") && v.get("changed") instanceof Boolean;
                }finally{c.disconnect();}
            }catch(Exception ignored){}
            final boolean ok=valid;
            runOnUiThread(()->{
                if(id!=sequence || isDestroyed())return;
                if(!ok){home("팀 서버를 확인할 수 없습니다. 주소와 Wi-Fi를 확인하세요.");return;}
                team=next;
                web.loadUrl(next.link);
            });
        });
    }
    private HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        c.setInstanceFollowRedirects(false);c.setConnectTimeout(8000);c.setReadTimeout(12000);return c;
    }
    private void settings() {
        new AlertDialog.Builder(this).setTitle("팀 연결").setMessage(team.origin+"\n팀 주소를 변경해도 이 기기의 로그인은 유지됩니다. 공용 기기에서는 먼저 로그아웃하세요.")
            .setNegativeButton("취소",null).setPositiveButton("주소 변경",(d,k)->{prefs.edit().clear().apply();home("");}).show();
    }
    private void notice(String s){runOnUiThread(()->{if(!isDestroyed()) Toast.makeText(this,s,Toast.LENGTH_LONG).show();});}
    @Override protected void onActivityResult(int request,int result,Intent intent) {
        super.onActivityResult(request,result,intent);
        Uri dest=result==RESULT_OK && intent!=null?intent.getData():null;
        if(request==PICK && chooser!=null){
            java.util.ArrayList<Uri> uris = new java.util.ArrayList<>();
            if(dest!=null)uris.add(dest);
            if(result==RESULT_OK && intent!=null && intent.getClipData()!=null)
                for(int i=0;i<intent.getClipData().getItemCount();i++)uris.add(intent.getClipData().getItemAt(i).getUri());
            uris.removeIf(u->u==null || !"content".equals(u.getScheme()));
            chooser.onReceiveValue(uris.isEmpty()?null:uris.toArray(new Uri[0]));chooser=null;
        }
        if(request!=SAVE)return;
        String url=transfer;transfer=null;
        if (url==null || dest==null || !"content".equals(dest.getScheme()) || team==null || !team.owns(url))return;
        String cookie=CookieManager.getInstance().getCookie(url);
        String agent=web.getSettings().getUserAgentString();
        io.execute(()->{
            try{
                HttpURLConnection c=open(url);
                c.setReadTimeout(60000);
                if(cookie!=null)c.setRequestProperty("Cookie",cookie);
                c.setRequestProperty("User-Agent",agent);
                try {
                    if(c.getResponseCode()!=200)throw new IOException();
                    try(InputStream in=c.getInputStream();OutputStream out=getContentResolver().openOutputStream(dest,"wt")){
                        byte[] b=new byte[65536];long bytes=0;
                        for(int n;(n=in.read(b))!=-1;){out.write(b,0,n);bytes+=n;}
                        if(c.getContentLengthLong()>=0 && c.getContentLengthLong()!=bytes)throw new IOException();
                    }
                }finally{c.disconnect();}
                notice("파일을 저장했습니다.");
            }catch(Exception e){notice("저장하지 못했습니다. 불완전한 파일이 있으면 삭제하고 다시 시도하세요.");}
        });
    }
    @Override public void onBackPressed(){
        web.evaluateJavascript("!!window.AnnecyMobile && window.AnnecyMobile.back()",v->{if(!"true".equals(v))moveTaskToBack(true);});
    }
    @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
    @Override protected void onDestroy(){sequence++;io.shutdownNow();web.destroy();super.onDestroy();}
}
