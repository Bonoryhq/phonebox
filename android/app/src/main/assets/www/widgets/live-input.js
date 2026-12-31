// Android WebView can report the IME's composing text before updating the DOM value (or fire input only on commit).
// Mirror that provisional text while it is being edited, then reconcile the committed value. The consumer diffs
// successive values, so the same compositionupdate/beforeinput/input/commit must never type the text twice.
export function bindLiveInput(field, onValue) {
  let composition = null;
  const start = () => {
    const value = field.value;
    const from = field.selectionStart ?? value.length;
    const to = field.selectionEnd ?? from;
    composition = { prefix: value.slice(0, from), suffix: value.slice(to), initial: value, preview: value };
  };
  const preview = (data) => {
    if (!composition) start();
    if (typeof data !== 'string') return;
    composition.preview = composition.prefix + data + composition.suffix;
    onValue(composition.preview, true);
  };
  const isComposing = () => composition !== null;
  const composingInput = (event) => {
    if (event.inputType === 'insertCompositionText' && typeof event.data === 'string') {
      preview(event.data);
      return true;
    }
    if (event.inputType === 'deleteCompositionText' && composition) {
      preview('');
      return true;
    }
    return false;
  };
  field.addEventListener('compositionstart', start);
  field.addEventListener('compositionupdate', (event) => preview(event.data));
  field.addEventListener('beforeinput', (event) => {
    // Older Android IMEs may emit this event but not an input event before commit.
    if (event.isComposing || composition) composingInput(event);
  });
  field.addEventListener('input', (event) => {
    if (composition) {
      if (!composingInput(event)) {
        const value = field.value;
        // A stale DOM value is not a deletion of the preview that we already sent.
        if (value !== composition.initial || value === composition.preview) onValue(value, true);
      }
    } else if (!event.isComposing || !composingInput(event)) {
      onValue(field.value, false);
    }
  });
  field.addEventListener('compositionend', (event) => {
    if (!composition) return;
    const current = composition;
    composition = null;
    // The final input event may arrive after compositionend. Use its data now, and let the next input reconcile
    // the DOM value without repeating it. A cancelled composition has empty data; the DOM is authoritative then.
    const committed = typeof event.data === 'string' && event.data !== ''
      ? current.prefix + event.data + current.suffix : field.value;
    onValue(committed, true); // don't reset the field mid-commit
  });
  return { isComposing, reset: () => { composition = null; } };
}
