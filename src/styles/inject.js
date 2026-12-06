import overlayCss from './overlay.css?raw';
import controlsCss from './controls.css?raw';

const COMBINED_CSS = `${overlayCss}\n${controlsCss}`;

export function injectStyles() {
  if (document.getElementById('ytfc-styles')) return;

  const styleEl = document.createElement('style');
  styleEl.id = 'ytfc-styles';
  styleEl.textContent = COMBINED_CSS;
  (document.head || document.documentElement).appendChild(styleEl);
}
