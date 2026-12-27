import { createHash as create } from 'node:crypto';
export function createHash() {
  const digest = create('sha256');
  return {
    update(data) { digest.update(data); return this; },
    async digest(encoding) { return digest.digest(encoding); },
  };
}
