'use strict';
// No microphone, camera or recordings. Only a selected display is published.
const ScreenShare = (() => {
  let media, token, timer, native;
  async function send(blob) {
    const res = await fetch('/display', {
      method: 'POST',
      headers: { 'X-Annecy': '1', 'X-Display': token },
      body: blob,
    });
    if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || '화면 공유가 종료되었습니다.');
  }
  function stop() {
    clearTimeout(timer);
    if (native) native.postMessage('stop').catch(() => {});
    native = null;
    if (token) send('').catch(() => {});
    token = '';
    media?.getTracks().forEach((t) => t.stop());
    media = null;
    document.getElementById('presenting')?.remove();
    if (location.hash.startsWith('#display='))
      document.getElementById('root').textContent = '공유를 종료했습니다. 이 창을 닫으세요.';
  }
  async function publish(key, provided) {
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw Error('PC 브라우저의 HTTPS 또는 이 Mac의 로컬 주소에서 실행하세요.');
    const capture =
      provided || (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false }));
    media = capture;
    token = key;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.srcObject = media;
    media.getVideoTracks()[0].onended = stop;
    const button = document.createElement('button');
    button.id = 'presenting';
    button.className = 'button danger';
    button.textContent = '● 화면 공유 중 · 종료';
    button.onclick = stop;
    document.body.append(button);
    const canvas = document.createElement('canvas');
    async function post() {
      if (media !== capture) return;
      try {
        canvas.width = Math.min(1600, v.videoWidth);
        canvas.height = Math.round((v.videoHeight * canvas.width) / v.videoWidth);
        canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.68));
        if (media !== capture) return;
        if (!blob) throw Error('공유 실패');
        await send(blob);
        timer = setTimeout(post, 320);
      } catch {
        stop();
      }
    }
    try {
      await v.play();
      await post();
    } catch (e) {
      stop();
      throw e;
    }
  }
  window.addEventListener('pagehide', stop);
  function helper() {
    const id = location.hash.slice(9);
    $('#root').innerHTML =
      '<div class="splash"><h2>Annecy Talk 화면 공유</h2><p>선택한 화면이 요청한 대화방에 실시간으로 표시됩니다. 본인이 시작한 요청인지 확인하세요. 소리는 공유하지 않습니다.</p><button class="button primary" id="chooseDisplay">화면 선택</button><small></small></div>';
    $('#chooseDisplay').onclick = () => {
      if (!media) publish(id).catch((e) => ($('#root small').textContent = e.message));
    };
  }
  async function shareWindow(bridge, roomId) {
    native = bridge;
    const button = document.createElement('button');
    button.id = 'presenting';
    button.className = 'button danger';
    button.textContent = '● 창 공유 중 · 종료';
    document.body.append(button);
    button.onclick = stop;
    try {
      const { token: key, id } = await api('/screen', { room: roomId });
      if (!button.isConnected) {
        await api('/screen', { stop: id });
        return;
      }
      token = key;
      async function next() {
        if (token !== key) return;
        try {
          const bytes = await bridge.postMessage('read');
          if (token !== key) return;
          const binary = atob(bytes);
          const data = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
          await send(new Blob([data], { type: 'image/jpeg' }));
          if (token === key) timer = setTimeout(next, 320);
        } catch (e) {
          if (token === key) {
            stop();
            toast(e.message || '창 공유가 종료되었습니다.');
          }
        }
      }
      await next();
    } catch (e) {
      stop();
      throw e;
    }
  }
  async function start() {
    if (token || native) throw Error('현재 공유를 먼저 종료하세요.');
    const id = current;
    if (
      !window.confirm(
        roomLabel(room(id)) + ' ' + tr('참여자에게 선택한 화면을 공유할까요? 민감한 창은 닫아 주세요.'),
      )
    )
      return;
    const bridge = window.webkit?.messageHandlers?.windowShare;
    if (bridge) {
      const choice = await bridge.postMessage('choose');
      if (!choice) return;
      if (choice === 'chosen') return shareWindow(bridge, id);
    }
    if (window.webkit?.messageHandlers?.capture) {
      const key = await api('/screen', { room: id });
      return modal(
        '화면 공유',
        '<p>브라우저에서 공유할 화면을 선택하세요. 90초 안에 시작하세요.</p><a class="button primary" target="_blank" rel="noreferrer" href="/#display=' +
          h(key.token) +
          '">화면 선택 열기</a>',
      );
    }
    if (!navigator.mediaDevices?.getDisplayMedia) throw Error('HTTPS의 PC 브라우저에서 공유를 시작하세요.');
    const promise = navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    const track = await promise;
    try {
      const key = await api('/screen', { room: id });
      await publish(key.token, track);
    } catch (e) {
      track.getTracks().forEach((t) => t.stop());
      throw e;
    }
  }
  function watch(id) {
    modal('공유 화면', '<img id="watch" class="fullimg" alt="실시간 화면">', '', '', true);
    const img = $('#watch');
    function next() {
      if (img.isConnected) img.src = '/screen/' + id + '?t=' + Date.now();
    }
    img.onload = () => setTimeout(next, 330);
    img.onerror = () => {
      if (img.isConnected) {
        closeModal();
        toast('화면 공유가 끝났습니다.');
      }
    };
    next();
  }
  return { start, watch, helper, stop };
})();

// The desktop chooser supplies a user-selected stream, never audio or camera access.
async function windowsCapture(kind) {
  const movie = kind === 'video';
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: movie ? 24 : 5 },
      audio: false,
    });
    let blob;
    if (movie) {
      blob = await recordWindow(stream);
    } else {
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      const frame = document.createElement('canvas');
      frame.width = video.videoWidth;
      frame.height = video.videoHeight;
      frame.getContext('2d').drawImage(video, 0, 0);
      stream.getTracks().forEach((t) => t.stop());
      blob = await cropWindow(frame);
    }
    if (!blob?.size) return;
    return new File(
      [blob],
      (movie ? '화면 녹화 ' : '화면 캡처 ') +
        isoLocal(Date.now()).replace(':', '-') +
        (movie ? '.webm' : '.png'),
      { type: movie ? 'video/webm' : 'image/png' },
    );
  } catch (error) {
    if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') throw error;
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}
function recordWindow(stream) {
  return new Promise((resolve, reject) => {
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 4500000 });
    const button = document.createElement('button'),
      chunks = [];
    button.className = 'button danger winRecord';
    button.textContent = '● 녹화 중 · 종료 (최대 30초)';
    const stop = () => {
      if (recorder.state !== 'inactive') recorder.stop();
    };
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      clearTimeout(timer);
      button.remove();
      resolve(new Blob(chunks, { type: 'video/webm' }));
    };
    recorder.onerror = (e) => {
      clearTimeout(timer);
      button.remove();
      reject(e.error);
    };
    button.onclick = stop;
    stream.getVideoTracks()[0].onended = stop;
    recorder.start(1000);
    const timer = setTimeout(stop, 30000);
    document.body.append(button);
  });
}
function cropWindow(frame) {
  return new Promise((resolve) => {
    const picker = document.createElement('dialog');
    picker.className = 'winCrop';
    picker.innerHTML =
      '<div>드래그해서 첨부할 영역을 선택하세요.<button class="button">취소</button><button class="button primary">전체 첨부</button></div>';
    const [cancel, full] = picker.querySelectorAll('button');
    const ctx = frame.getContext('2d'),
      source = document.createElement('canvas');
    source.width = frame.width;
    source.height = frame.height;
    source.getContext('2d').drawImage(frame, 0, 0);
    picker.append(frame);
    document.body.append(picker);
    let anchor;
    function point(e) {
      const r = frame.getBoundingClientRect();
      return [
        Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * frame.width),
        Math.round(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * frame.height),
      ];
    }
    function rect(e) {
      const [x, y] = point(e),
        [a, b] = anchor;
      return [Math.min(x, a), Math.min(y, b), Math.abs(x - a), Math.abs(y - b)];
    }
    function finish(image) {
      picker.remove();
      if (image) image.toBlob(resolve, 'image/png');
      else resolve();
    }
    frame.onpointerdown = (e) => {
      anchor = point(e);
      frame.setPointerCapture(e.pointerId);
    };
    frame.onpointermove = (e) => {
      if (!anchor) return;
      const area = rect(e);
      ctx.drawImage(source, 0, 0);
      ctx.fillStyle = 'rgba(15,23,42,.52)';
      ctx.fillRect(0, 0, frame.width, frame.height);
      if (area[2] && area[3]) ctx.drawImage(source, ...area, ...area);
    };
    frame.onpointerup = (e) => {
      if (!anchor) return;
      const [x, y, w, h] = rect(e);
      anchor = null;
      if (w < 4 || h < 4) {
        ctx.drawImage(source, 0, 0);
        return;
      }
      const cropped = document.createElement('canvas');
      cropped.width = w;
      cropped.height = h;
      cropped.getContext('2d').drawImage(source, x, y, w, h, 0, 0, w, h);
      finish(cropped);
    };
    cancel.onclick = picker.oncancel = () => finish();
    full.onclick = () => finish(source);
    picker.showModal();
  });
}
