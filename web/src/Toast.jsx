import { useEffect, useState } from 'react';

/** The message about the current transaction, floating above the page. */
export default function Toast({ status, onClose }) {
  const [copied, setCopied] = useState(false);
  const { kind, title, text, hash } = status;

  // A success goes away by itself. A wait or a failure stays until dealt with.
  useEffect(() => {
    setCopied(false);
    if (kind !== 'ok') return;
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
    } catch {
      window.prompt('Transaction id', hash);
    }
  }

  return (
    <div className="toasts" role="status">
      {title && (
        <div className={`toast ${kind}`}>
          <span className="icon" aria-hidden="true">{kind === 'ok' ? '✓' : kind === 'error' ? '!' : ''}</span>
          <div>
            <b>{title}</b>
            {text && <p>{text}</p>}
            {hash && (
              <button className="txid" onClick={copy} title="Copy transaction id">
                {copied ? 'Copied' : `${hash.slice(0, 8)}…${hash.slice(-6)} · Copy`}
              </button>
            )}
          </div>
          <button className="close" onClick={onClose} aria-label="Dismiss">×</button>
        </div>
      )}
    </div>
  );
}
