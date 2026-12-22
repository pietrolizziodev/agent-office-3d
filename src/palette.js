import { Color } from 'three';

// Colours can be overridden with CSS variables on the host element or any ancestor,
// for example --office-wall: #ffffff. Anything that is not #rrggbb is ignored.
const DEFAULTS = {
  background: '#d9dedb', shadow: '#1d2a2b', paving: '#cbd1cd', floor: '#e3e2dc', wall: '#f3f3ef', slab: '#c4c9c5',
  frame: '#3a4446', glass: '#9fb6ba', window: '#bcd0d3', desk: '#c79f6b', chair: '#4d5759', device: '#252c2e',
  foliage: '#6f8f6a', pot: '#e9e7df', carton: '#b98d58', head: '#ecd9bb', contact: '#1d2a2b', smoke: '#5b6567', selection: '#1c2325',
  workflow: '#c65a32', session: '#2f6390', service: '#3b8070', supervisor: '#23292b', technician: '#dfa321',
  working: '#2c9a57', waiting: '#e0b03a', error: '#d2342b', stopped: '#8b9596', attention: '#d2342b',
  'screen-working': '#bfe3dc', 'screen-waiting': '#e6d9a8', 'screen-error': '#e2463c', 'screen-stopped': '#384144',
};

export function readPalette(host) {
  const style = getComputedStyle(host);
  const palette = {};
  for (const [name, fallback] of Object.entries(DEFAULTS)) {
    const value = style.getPropertyValue(`--office-${name}`).trim();
    palette[name] = new Color(/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
  }
  return palette;
}
