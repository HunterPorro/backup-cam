// Load a classic <script> once, on demand. The 1.5 MB TensorFlow bundle is only
// fetched on the Screen phone, never on the Camera phone or the home page.
const loading = new Map();
export function loadScript(src) {
  if (!loading.has(src)) {
    loading.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = resolve; s.onerror = () => { loading.delete(src); reject(new Error('Could not load ' + src)); };
      document.head.append(s);
    }));
  }
  return loading.get(src);
}
