import { createReadStream } from 'node:fs';
import { importDirectory } from '../src/directory.mjs';

const [file, digest, destination] = process.argv.slice(2);
if (process.argv.length !== 5) throw Error('Use import:directory -- export.geojson reviewed-sha256 /private/new.sqlite');
const chunks = [];
for await (const chunk of createReadStream(file, { end: 499_999 })) chunks.push(chunk);
console.log(JSON.stringify(await importDirectory(Buffer.concat(chunks), digest, destination)));
