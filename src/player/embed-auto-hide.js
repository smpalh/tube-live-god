export function bindEmbedAutoHide(video) {
  // The embed controls can be siblings of #movie_player. Use the iframe boundary.
  const root = document.documentElement;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let timer;

  function show() {
    clearTimeout(timer);
    root.classList.remove('ytfc-controls-idle');
  }

  function hide() {
    clearTimeout(timer);
    if (video.paused || video.ended || video.seeking) return;
    if (document.querySelector('#movie_player.ytp-settings-shown, #ytfc-embed-modal:not([hidden])'))
      return;
    if (document.querySelector('#bottom-sheet-wrapper [role="menu"]')?.getClientRects().length)
      return;
    root.classList.add('ytfc-controls-idle');
  }

  function move(event) {
    show();
    if (!event.buttons && !video.paused) {
      timer = setTimeout(() => {
        if (
          !document.querySelector(
            '#player-controls :is(button, a, [role="slider"]):hover, .ytp-chrome-bottom:hover',
          )
        )
          hide();
      }, 3000);
    }
  }

  root.addEventListener('mouseenter', move, { signal: controller.signal });
  root.addEventListener(
    'mouseleave',
    (event) => {
      if (!event.buttons) hide();
    },
    { signal: controller.signal },
  );
  for (const type of ['mousemove', 'mouseup']) document.addEventListener(type, move, options);
  for (const type of ['mousedown', 'keydown', 'touchstart', 'focusin']) {
    document.addEventListener(type, show, options);
  }
  video.addEventListener('pause', show, options);
  return () => {
    controller.abort();
    show();
  };
}
