// Videos on YouTube and Vimeo (core/videoEmbed.ts) and video/audio from the page folder (core/media.ts).
import assert from 'node:assert/strict';
import { parseVideoUrl, parseTime, playerUrl, pageUrl, embedHtml, bareUrlLine } from '../src/core/videoEmbed';
import { mediaKind, mediaHtml, isCardTarget, attachmentMarkdown } from '../src/core/media';
import { setLocale } from '../src/core/i18n/index';

// Texts on the cards are checked in German; English at the end
setLocale('de');

const id = 'dQw4w9WgXcQ';
// YouTube: all common forms
for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`, `https://m.youtube.com/watch?v=${id}&feature=share`,
  `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `https://www.youtube-nocookie.com/embed/${id}`, `http://youtube.com/live/${id}?si=x`]) {
  assert.deepEqual(parseVideoUrl(u), { provider: 'youtube', id }, u);
}
assert.deepEqual(parseVideoUrl(`https://youtu.be/${id}?t=90`), { provider: 'youtube', id, start: 90 });
assert.deepEqual(parseVideoUrl(`https://www.youtube.com/watch?v=${id}&t=1m30s`), { provider: 'youtube', id, start: 90 });
// No videos
for (const u of ['https://www.youtube.com/', 'https://www.youtube.com/@kanal', 'https://www.youtube.com/watch?v=kurz', 'https://example.com/watch?v=' + id,
  'javascript:alert(1)', 'not an address', `https://youtube.com.evil.example/watch?v=${id}`]) {
  assert.equal(parseVideoUrl(u), null, u);
}
// Vimeo
assert.deepEqual(parseVideoUrl('https://vimeo.com/76979871'), { provider: 'vimeo', id: '76979871' });
assert.deepEqual(parseVideoUrl('https://vimeo.com/76979871/abc123def0'), { provider: 'vimeo', id: '76979871', hash: 'abc123def0' });
assert.deepEqual(parseVideoUrl('https://player.vimeo.com/video/76979871?h=abc123&t=10'), { provider: 'vimeo', id: '76979871', hash: 'abc123', start: 10 });
assert.deepEqual(parseVideoUrl('https://vimeo.com/channels/staffpicks/76979871'), { provider: 'vimeo', id: '76979871' });
assert.equal(parseVideoUrl('https://vimeo.com/about'), null);

assert.equal(parseTime('1h2m3s'), 3723);
assert.equal(parseTime('45s'), 45);
assert.equal(parseTime('x'), undefined);

// Player only from the privacy addresses, never taken from the link
assert.equal(playerUrl({ provider: 'youtube', id, start: 5 }), `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&start=5`);
assert.equal(playerUrl({ provider: 'vimeo', id: '1234', hash: 'ab' }), 'https://player.vimeo.com/video/1234?autoplay=1&dnt=1&h=ab');
assert.equal(pageUrl({ provider: 'youtube', id }), `https://www.youtube.com/watch?v=${id}`);

const card = embedHtml({ provider: 'youtube', id }, 'Intro <new>', '400px');
assert.match(card, /^<a class="sd-embed" href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"/);
assert.match(card, /data-sd-embed="https:\/\/www\.youtube-nocookie\.com\/embed\//);
assert.match(card, /Intro &lt;new&gt;/);
assert.match(card, /style="width:400px"/);
assert.doesNotMatch(card, /<img|<iframe/, 'loads nothing before the click');
assert.match(embedHtml({ provider: 'vimeo', id: '1' }, 'https://vimeo.com/1'), /Vimeo-Video/);

assert.equal(bareUrlLine(`  https://youtu.be/${id}  `), `https://youtu.be/${id}`);
assert.equal(bareUrlLine(`<https://youtu.be/${id}>`), `https://youtu.be/${id}`);
assert.equal(bareUrlLine(`Siehe https://youtu.be/${id}`), null);

// Files
assert.equal(mediaKind('a/Demo.MP4'), 'video');
assert.equal(mediaKind('a/b.webm'), 'video');
assert.equal(mediaKind('a/c.mp3'), 'audio');
assert.ok(isCardTarget('a/Demo.mp4'));
assert.equal(attachmentMarkdown('Retoure.md', 'Retoure/demo.mp4', 'Demo'), '![Demo](Retoure/demo.mp4)');
const opts = { path: 'R/d.mp4', url: '/files/R/d.mp4', alt: 'Demo', exists: true };
assert.match(mediaHtml(opts), /^<video class="sd-video" src="\/files\/R\/d\.mp4" controls preload="metadata"/);
assert.match(mediaHtml({ ...opts, width: '400px' }), /style="width:400px"/);
assert.match(mediaHtml({ ...opts, card: true }), /sd-file-card/);
assert.match(mediaHtml({ ...opts, inline: true }), /^<a class="sd-media-inline-link"/);
assert.match(mediaHtml({ ...opts, exists: false }), /Video fehlt/); // i18n-ok
assert.match(mediaHtml({ ...opts, path: 'R/t.mp3', url: '/files/R/t.mp3' }), /<div class="sd-audio">.*<audio src="\/files\/R\/t\.mp3" controls/);

assert.match(card, /lädt erst beim Abspielen/); // i18n-ok

// English
setLocale('en');
assert.match(embedHtml({ provider: 'vimeo', id: '1' }, 'https://vimeo.com/1'), /Vimeo video/);
assert.match(embedHtml({ provider: 'youtube', id }, 'x'), /title="Play – loads the video from youtube-nocookie\.com"/);
assert.match(embedHtml({ provider: 'youtube', id }, 'x'), /YouTube · loads only when played/);
setLocale('de');

console.log('videoEmbed: ok');
