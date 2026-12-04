// One-time clean-up: shrinks photos that were uploaded before the app started resizing them.
// Each photo is replaced IN PLACE (same path), so every link already saved in the database keeps working.
//
//   DRY RUN (changes nothing, just reports):   node compress.mjs
//   FOR REAL:                                  node compress.mjs --apply
//
// Needs two environment variables (the service-role key is in Supabase > Project Settings > API; keep it secret,
// never put it in the app or commit it):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import ws from 'ws';

const APPLY = process.argv.includes('--apply');
const BUCKETS = ['listing-images', 'avatars'];
const ONLY_BIGGER_THAN = 300 * 1024; // leave anything already under ~300 KB alone
const MAX_EDGE = 1280;
const AVATAR_EDGE = 512;

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
  process.exit(1);
}
// Node 20 has no built-in WebSocket, which the Supabase client wants even though this script never uses realtime.
const supabase = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: ws } });

// Lists every file in a bucket, walking into the per-user folders.
async function listAll(bucket, prefix = '') {
  const out = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 100, offset });
    if (error) throw error;
    if (!data.length) break;
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) out.push(...(await listAll(bucket, path))); // a folder
      else out.push({ path, size: item.metadata?.size ?? 0, type: item.metadata?.mimetype ?? '' });
    }
    if (data.length < 100) break;
    offset += 100;
  }
  return out;
}

let before = 0;
let after = 0;
let changed = 0;

for (const bucket of BUCKETS) {
  const files = (await listAll(bucket)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f.path));
  console.log(`\n${bucket}: ${files.length} photos`);

  for (const f of files) {
    if (f.size < ONLY_BIGGER_THAN) continue;
    const edge = /avatar_/.test(f.path) ? AVATAR_EDGE : MAX_EDGE;

    const { data: blob, error: dlError } = await supabase.storage.from(bucket).download(f.path);
    if (dlError) { console.warn(`  skip ${f.path}: ${dlError.message}`); continue; }

    const input = Buffer.from(await blob.arrayBuffer());
    const output = await sharp(input)
      .rotate() // apply the phone's rotation flag, then it can be dropped
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();

    if (output.length >= input.length * 0.9) continue; // not worth touching

    before += input.length;
    after += output.length;
    changed += 1;
    console.log(`  ${f.path}: ${(input.length / 1048576).toFixed(1)} MB -> ${(output.length / 1024).toFixed(0)} KB`);

    if (APPLY) {
      const { error: upError } = await supabase.storage
        .from(bucket)
        .upload(f.path, output, { contentType: 'image/jpeg', upsert: true, cacheControl: '31536000' });
      if (upError) console.warn(`  FAILED to replace ${f.path}: ${upError.message}`);
    }
  }
}

console.log(`\n${APPLY ? 'Replaced' : 'Would replace'} ${changed} photos: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);
if (!APPLY) console.log('That was a dry run. Run again with --apply to do it.');
