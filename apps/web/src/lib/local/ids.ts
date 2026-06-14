// ObjectId-like id generator. 24 lowercase hex chars: an 8-hex seconds
// timestamp prefix followed by a 16-hex monotonic counter. Two properties the
// app relies on: ids are valid against objectIdSchema (/^[a-f0-9]{24}$/), and
// string comparison orders them by creation time (read cursors and message
// ordering compare ids lexically).

let counter = Math.floor(Math.random() * 0xffffffff);

export function oid(date: Date = new Date()): string {
  const ts = Math.floor(date.getTime() / 1000)
    .toString(16)
    .padStart(8, '0')
    .slice(-8);
  counter = (counter + 1) >>> 0;
  const tail = counter.toString(16).padStart(16, '0').slice(-16);
  return (ts + tail).slice(0, 24);
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  // Fallback for older browsers.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
