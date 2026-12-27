// Synchronous hash implementation is needed when an API module is bundled for a client page.
export function createHash() {
  let pending = new Uint8Array();
  return {
    update(input) {
      const chunk = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
      const joined = new Uint8Array(pending.length + chunk.length);
      joined.set(pending);
      joined.set(chunk, pending.length);
      pending = joined;
      return this;
    },
    async digest(encoding) {
      const bytes = await crypto.subtle.digest('SHA-256', pending);
      return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join(encoding === 'hex' ? '' : '-');
    },
  };
}
