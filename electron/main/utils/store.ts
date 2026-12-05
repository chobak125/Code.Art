import { createHash } from 'node:crypto';
import os from 'node:os';
import ElectronStore from 'electron-store';

function deriveLocalStoreKey(): string {
  const material = `codeart-desktop:${os.hostname()}:${os.userInfo().username}`;
  return createHash('sha256').update(material).digest('hex');
}

export const store = new ElectronStore<any>({
  name: 'codeart-desktop',
  encryptionKey: deriveLocalStoreKey(),
});
