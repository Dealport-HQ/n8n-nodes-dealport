import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = join(rootDir, 'dist', 'nodes', 'Dealport');

mkdirSync(targetDir, { recursive: true });
copyFileSync(
  join(rootDir, 'nodes', 'Dealport', 'dealport.svg'),
  join(targetDir, 'dealport.svg'),
);
copyFileSync(
  join(rootDir, 'nodes', 'Dealport', 'Dealport.node.json'),
  join(targetDir, 'Dealport.node.json'),
);
