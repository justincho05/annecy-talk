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
      !window.confirm(roomLabel(room(id)) + ' 참여자에게 선택한 화면을 공유할까요? 민감한 창은 닫아 주세요.')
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
