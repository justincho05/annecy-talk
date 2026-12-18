package studio.annecy.talk;

import java.net.URI;
import java.util.Locale;

final class Team {
    final String origin;
    final String link;
    final boolean insecure;

    Team(String raw) {
        String text = raw.trim();
        if (text.length() > 512 || !text.matches("(?i)https?://[a-z0-9.-]+(:[0-9]{1,5})?/?(#(join=[0-9a-f]{64}|phone=[0-9a-f]{32}))?"))
            throw new IllegalArgumentException();
        URI uri = URI.create(text);
        String host = uri.getHost();
        int port = uri.getPort();
        if (host == null || port == 0 || port > 65535 || host.endsWith("."))
            throw new IllegalArgumentException();
        host = host.toLowerCase(Locale.ROOT);
        insecure = uri.getScheme().equalsIgnoreCase("http");
        if (insecure && !isPrivate(host)) throw new IllegalArgumentException();
        origin = (insecure ? "http://" : "https://") + host +
            ((port < 0 || port == (insecure ? 80 : 443)) ? "" : ":" + port);
        link = origin + "/" + (uri.getRawFragment() == null ? "" : "#" + uri.getRawFragment());
    }

    static boolean isPrivate(String h) {
        String[] pieces = h.split("\\.", -1);
        if (pieces.length != 4) return false;
        for (String p : pieces) {
            if (!p.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(p) > 255) return false;
        }
        int b = Integer.parseInt(pieces[1]);
        return pieces[0].equals("10") || (pieces[0].equals("192") && b == 168)
            || (pieces[0].equals("172") && b >= 16 && b <= 31);
    }

    boolean owns(String text) {
        try {
            URI url = URI.create(text);
            if (url.getRawUserInfo() != null || url.getHost() == null) return false;
            return new Team(url.getScheme() + "://" + url.getRawAuthority()).origin.equals(origin);
        } catch (RuntimeException ex) { return false; }
    }
}
