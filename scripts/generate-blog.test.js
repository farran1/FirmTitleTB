// Run with: node --test scripts/generate-blog.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const blog = require('./generate-blog');

const row = (o) => ({ Title: 'A post', Slug: 'a-post', Content: 'Hello', Date: '2026-05-01', Published: true, ...o });
const toPosts = (rows) => blog.rowsToPosts(rows.map((r) => ({ ...r, __order: Object.keys(r) })), '2026-06-01');

test('parses the gviz response with headers', () => {
  const raw = `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify({
    status: 'ok',
    table: {
      cols: [{ label: 'Title' }, { label: 'Slug' }, { label: 'Content' }, { label: 'Date' }, { label: 'Published' }],
      rows: [{ c: [{ v: 'Hi' }, { v: 'hi' }, { v: 'Body' }, { v: 'Date(2026,3,30)', f: '4/30/2026' }, { v: true }] }],
    },
  })});`;
  const posts = blog.rowsToPosts(blog.parseGvizResponse(raw), '2026-06-01');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].date, '2026-04-30');
});

test('explains a sheet that is not shared publicly', () => {
  assert.throws(() => blog.parseGvizResponse('<html><body>Sign in</body></html>'), /Anyone with the link/);
});

test('dates: gviz, ISO, US format, and invalid', () => {
  assert.equal(blog.parseDate({ v: 'Date(2026,0,5)' }), '2026-01-05');
  assert.equal(blog.parseDate('2026-6-8'), '2026-06-08');
  assert.equal(blog.parseDate({ v: 46000, f: '6/8/2026' }), '2026-06-08');
  assert.equal(blog.parseDate('2026-02-30'), null);
  assert.equal(blog.parseDate(''), null);
});

test('only published, dated, non-future posts are included, newest first', () => {
  const posts = toPosts([
    row({ Slug: 'old', Date: '2026-01-01' }),
    row({ Slug: 'draft', Published: false }),
    row({ Slug: 'scheduled', Date: '2026-07-01' }),
    row({ Slug: 'undated', Date: '' }),
    row({ Slug: 'new', Date: '2026-05-31', Published: 'TRUE' }),
  ]);
  assert.deepEqual(posts.map((p) => p.slug), ['new', 'old']);
});

test('slugs cannot escape the blog directory or hit reserved names', () => {
  assert.equal(blog.normalizeSlug('../../index'), 'index');
  assert.equal(blog.normalizeSlug('/blog/My Post!/'), 'My-Post');
  assert.equal(blog.normalizeSlug('Estate-in-Thonotosassa'), 'Estate-in-Thonotosassa');
  assert.deepEqual(toPosts([row({ Slug: '../index' }), row({ Slug: 'feed' })]), []);
});

test('duplicate slugs keep the newest post', () => {
  const posts = toPosts([row({ Title: 'Old', Date: '2026-01-01' }), row({ Title: 'New', Date: '2026-02-01' })]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].title, 'New');
});

test('columns are matched by header name in any order, with optional columns', () => {
  const posts = toPosts([{ Published: 'yes', Date: '2026-05-01', Category: 'Closings', Content: 'x', Slug: 's', Title: 'T', Image: 'https://drive.google.com/file/d/abcdefghijklmnop/view' }]);
  assert.equal(posts[0].category, 'Closings');
  assert.equal(posts[0].image, 'https://lh3.googleusercontent.com/d/abcdefghijklmnop');
});

test('content is escaped and supports links, bold, headings and lists', () => {
  const html = blog.contentToHtml('<script>alert(1)</script> & **bold**\n[site](https://example.com/a?b=1&c=2)\n\n## Heading\n\n- one\n- two\n\nSee https://example.com/x.');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(html.includes('href="https://example.com/a?b=1&amp;c=2"'));
  assert.ok(html.includes('<h2>Heading</h2>'));
  assert.ok(html.includes('<li>two</li>'));
  assert.ok(html.includes('href="https://example.com/x"'), 'trailing period is not part of the link');
  assert.ok(!blog.renderInline('[x](javascript:alert(1))').includes('href'));
});

test('post pages escape titles everywhere, including JSON-LD', () => {
  const [post] = toPosts([row({ Title: 'Evil </script><img src=x onerror=alert(1)> "quote"' })]);
  const html = blog.generatePostHtml(post, [post], '/blog/blog.css');
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('</script><img'));
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.equal(JSON.parse(ld)['@graph'][0].headline, post.title);
});

test('excerpts truncate on a word boundary', () => {
  assert.equal(blog.truncate('one two three four', 12), 'one two…');
  assert.equal(blog.truncate('short', 12), 'short');
});

test('sitemap: blog entries are replaced and lastmod is stable', () => {
  const base = '<?xml version="1.0"?>\n<urlset>\n  <url>\n    <loc>https://firmtitletb.com/</loc>\n  </url>\n  <url>\n    <loc>https://firmtitletb.com/blog/gone</loc>\n  </url>\n</urlset>\n';
  const posts = toPosts([row({ Slug: 'a', Date: '2026-05-02' }), row({ Slug: 'b', Date: '2026-05-01' })]);
  const out = blog.updateSitemapXml(base, posts);
  assert.ok(!out.includes('/blog/gone'));
  assert.ok(out.includes('<loc>https://firmtitletb.com/</loc>'));
  assert.match(out, /<loc>https:\/\/firmtitletb\.com\/blog\/<\/loc>\s*<lastmod>2026-05-02<\/lastmod>/);
  assert.equal(blog.updateSitemapXml(out, posts), out, 'second run is a no-op');
});

test('RSS feed is well-formed enough to escape special characters', () => {
  const posts = toPosts([row({ Title: 'Q&A <today>' })]);
  const feed = blog.generateFeed(posts);
  assert.ok(feed.includes('<title>Q&amp;A &lt;today&gt;</title>'));
});

test('private-sheet rows (Sheets API values) parse like the public feed', () => {
  const rows = blog.valuesToRows([
    ['Title', 'Slug', 'Content', 'Date', 'Published', 'Category'],
    ['Hello', 'hello', 'Body', '6/8/2026', true, 'Closings'],
    ['Draft', 'draft', 'Body', '6/9/2026', false],
    [],
  ]);
  const posts = blog.rowsToPosts(rows, '2026-07-01');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].date, '2026-06-08');
  assert.equal(posts[0].category, 'Closings');
});

test('label-style titles get a headline from the post, real titles are kept', () => {
  const [hotel, closing, real, long] = toPosts([
    row({ Slug: 'hotel', Title: 'development Update', Date: '2026-05-04', Content: '🚨 Tampa Hospitality Expansion News 🚨\n\nHotel Ora is growing.' }),
    row({ Slug: 'mcelroy', Title: 'closing', Date: '2026-05-03', Content: 'CLOSED💥\n\n📍 4810 W McElroy Ave Unit 17, Tampa, FL 33611\n$568,500\n2 beds | 3 baths\n\nGreat sale.' }),
    row({ Slug: 'guide', Title: 'How Title Insurance Works', Date: '2026-05-02', Content: 'Intro paragraph here.' }),
    row({ Slug: 'month', Title: 'holiday', Date: '2026-05-01', Content: 'June is National Homeownership Month, a great reminder of what it really means to own a place you can call your own.\n\nMore.' }),
  ]);
  assert.equal(hotel.displayTitle, 'Tampa Hospitality Expansion News');
  assert.equal(hotel.body, 'Hotel Ora is growing.');
  assert.equal(hotel.category, 'Tampa Bay Development');
  assert.equal(closing.displayTitle, 'Closed: 4810 W McElroy Ave Unit 17, Tampa, FL 33611');
  assert.equal(closing.category, 'Recent Closings');
  assert.ok(closing.body.startsWith('📍'), 'the bare "CLOSED" opener is dropped');
  assert.ok(blog.contentToHtml(closing.body).includes('<p class="listing-price">$568,500</p>'));
  assert.equal(real.displayTitle, 'How Title Insurance Works');
  assert.equal(long.displayTitle, 'June is National Homeownership Month');
  assert.ok(long.body.startsWith('June is National'), 'a shortened headline keeps the full sentence in the body');
});

test('a Category column wins over the automatic category', () => {
  const [post] = toPosts([row({ Title: 'development Update', Category: 'Market News' })]);
  assert.equal(post.category, 'Market News');
});

test('footer uses the legal business name', () => {
  const [post] = toPosts([row({})]);
  assert.match(blog.generatePostHtml(post, [post], '/blog/blog.css'), /Firm Title TB, LLC\. All rights reserved\./);
});

test('closing posts work without the pin emoji', () => {
  const [post] = toPosts([row({ Title: 'closing', Content: 'CLOSED\n\n410 S Armenia Ave Unit 926, Tampa, FL 33609\n$375,000\n2 beds | 2 baths\n\nGreat condo.' })]);
  assert.equal(post.displayTitle, 'Closed: 410 S Armenia Ave Unit 926, Tampa, FL 33609');
  const html = blog.contentToHtml(post.body);
  assert.ok(html.includes('<p class="listing-price">$375,000</p>'));
  assert.ok(html.includes('<p class="listing-address">410 S Armenia Ave Unit 926, Tampa, FL 33609</p>'));
  assert.ok(blog.generateBlogListHtml([post], '/blog/blog.css').includes('<span class="cover-price">$375,000</span>'));
});

test('blog addresses end in a slash, matching how GitHub Pages serves them', () => {
  const posts = toPosts([row({ Slug: 'a', Date: '2026-05-02' }), row({ Slug: 'b', Date: '2026-05-01' })]);
  const post = blog.generatePostHtml(posts[0], posts, '/blog/blog.css');
  assert.ok(post.includes('<link rel="canonical" href="https://firmtitletb.com/blog/a/" />'));
  assert.ok(post.includes('href="/blog/b/"'), 'links to other posts');
  assert.ok(!/href="\/blog"/.test(post) && !/href="\/blog\/[A-Za-z0-9-]+"/.test(post), 'no link without the slash');
  const list = blog.generateBlogListHtml(posts, '/blog/blog.css');
  assert.ok(list.includes('<link rel="canonical" href="https://firmtitletb.com/blog/" />'));
  assert.ok(blog.generateFeed(posts).includes('<link>https://firmtitletb.com/blog/a/</link>'));
  assert.ok(blog.updateSitemapXml('<urlset>\n</urlset>\n', posts).includes('<loc>https://firmtitletb.com/blog/b/</loc>'));
});

/* ---------------------------------------------------------------- Google Doc posts */

// Shaped like Google Docs' "Download → Markdown" export of a post written in Word.
const DOC_MARKDOWN = [
  '# The Ultimate Christmas Gift: Protect Your Florida Home',
  '',
  'The best gift you can give your family this year won\u2019t need wrapping paper\\.',
  '',
  '## Why Probate Is the Gift Nobody Wants',
  '',
  'Here\u2019s what your family may face:',
  '',
  '1. **Time\\.** Probate often takes many months\\.',
  '2. **Cost\\.** Fees come out of what you leave behind\\.',
  '',
  '**Check Your List Twice**',
  '',
  '* Married? Your spouse likely needs to sign\\.',
  '* It *only* covers this one property\\.',
  '',
  'Call 813\\.812\\.4949 or visit [our site](https://firmtitletb.com/)\\.  ',
  '![][image1]',
  '',
  '[image1]: <data:image/png;base64,iVBORw0KGgo=>',
].join('\n');

test('Google Doc markdown becomes the blog format, keeping headings, lists, bold and italics', () => {
  const { title, content } = blog.docMarkdownToContent(DOC_MARKDOWN);
  assert.equal(title, 'The Ultimate Christmas Gift: Protect Your Florida Home');
  assert.doesNotMatch(content, /data:image|\\\.|# The Ultimate/);
  const html = blog.contentToHtml(content);
  assert.match(html, /<h2>Why Probate Is the Gift Nobody Wants<\/h2>/);
  assert.match(html, /<h2>Check Your List Twice<\/h2>/);
  assert.match(html, /<ol>\n  <li><strong>Time.<\/strong> Probate often takes many months.<\/li>\n  <li><strong>Cost.<\/strong>/);
  assert.match(html, /<ul>\n  <li>Married\? Your spouse likely needs to sign.<\/li>\n  <li>It <em>only<\/em> covers/);
  assert.match(html, /Call 813.812.4949 or visit <a href="https:\/\/firmtitletb.com\/">our site<\/a>\./);
});

test('rows with a Doc link read the post from the Doc; its title line becomes the headline', async () => {
  const rows = [
    { Title: "A Gift for Your Heirs - Scott's Blog", Slug: 'lady-bird-deed', Doc: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit', Content: '', Date: '2026-05-01', Published: true },
    { Title: 'Plain post', Slug: 'plain', Doc: '', Content: 'From the sheet', Date: '2026-05-02', Published: true },
    { Title: 'Draft', Slug: 'draft', Doc: 'https://docs.google.com/document/d/1ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ/edit', Content: '', Date: '2026-05-03', Published: false },
  ].map((r) => ({ ...r, __order: Object.keys(r) }));
  const fetched = [];
  await blog.loadDocs(rows, { credentialsJson: '', fetchDoc: async (id) => { fetched.push(id); return DOC_MARKDOWN; } });
  assert.deepEqual(fetched, ['1AbCdEfGhIjKlMnOpQrStUvWxYz012345']); // drafts aren't downloaded
  const posts = blog.rowsToPosts(rows, '2026-06-01');
  const doc = posts.find((p) => p.slug === 'lady-bird-deed');
  assert.equal(doc.displayTitle, 'The Ultimate Christmas Gift: Protect Your Florida Home');
  assert.match(doc.content, /^The best gift/);
  assert.equal(posts.find((p) => p.slug === 'plain').content, 'From the sheet');
});

test('a Doc that cannot be read falls back to the Content cell, or is skipped with a clear warning', async () => {
  const rows = [
    { Title: 'Has backup', Slug: 'backup', Doc: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit', Content: 'Sheet text', Date: '2026-05-01', Published: true },
    { Title: 'No backup', Slug: 'nobackup', Doc: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz099999/edit', Content: '', Date: '2026-05-01', Published: true },
    { Title: 'Word file', Slug: 'word', Doc: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0777/view', Content: '', Date: '2026-05-01', Published: true },
  ].map((r) => ({ ...r, __order: Object.keys(r) }));
  const before = blog.warnings.length;
  await blog.loadDocs(rows, { credentialsJson: '', fetchDoc: async () => { throw new Error('not shared'); } });
  const posts = blog.rowsToPosts(rows, '2026-06-01');
  assert.deepEqual(posts.map((p) => p.slug), ['backup']);
  assert.equal(posts[0].content, 'Sheet text');
  const added = blog.warnings.slice(before).join('\n');
  assert.match(added, /couldn't read the Google Doc — not shared/);
  assert.match(added, /Save as Google Docs/);
});

test('sheets with only Title, Slug, Doc, Date and Published columns are recognised', () => {
  const posts = toPosts([{ Title: 'A post', Slug: 'a-post', Doc: '', Date: '2026-05-01', Published: true, __doc: { title: '', content: 'Body' } }]);
  assert.equal(posts[0].content, 'Body');
});

/* ---------------------------------------------------------------- Word files in the Publish folder */

const fs = require('fs');
const path = require('path');
const SAMPLE_DOCX = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-post.docx'));

test('a Word file keeps its Title, headings, bold, italics, lists and links', () => {
  const md = blog.docxToMarkdown(SAMPLE_DOCX);
  const post = blog.fileToPost({ name: 'Lady Bird Deed.docx', createdTime: '2026-12-10T15:00:00Z' }, md, '2026-12-20');
  assert.equal(post.slug, 'lady-bird-deed');
  assert.equal(post.title, 'The Ultimate Christmas Gift: Protect Your Florida Home');
  assert.equal(post.date, '2026-12-17'); // from the date line under the title, which is removed
  assert.equal(post.category, "Scott's Blog");
  assert.doesNotMatch(post.content, /Dec 17, 2026/);
  const html = blog.contentToHtml(post.content);
  assert.match(html, /^<h2>The Gift That Doesn’t Fit Under the Tree<\/h2>/);
  assert.match(html, /won’t need <em>wrapping paper<\/em>\. It’s a single page that keeps your home out of probate &amp; court\./);
  assert.match(html, /<ol>\n  <li><strong>Time\.<\/strong> Probate often takes many months\.<\/li>\n  <li><strong>Cost\.<\/strong>/);
  assert.match(html, /<h2>Check Your List Twice<\/h2>/);
  assert.match(html, /<ul>\n  <li>Married\? Your spouse likely needs to sign\.<\/li>/);
  assert.match(html, /<a href="https:\/\/firmtitletb.com\/">www.FirmTitleTB.com<\/a>/);
});

test('Word posts: file name gives the address, upload day the date, a future date schedules it', () => {
  assert.equal(blog.slugFromFileName("Amendment 3 – Scott's Take.docx"), 'amendment-3-scotts-take');
  const md = 'Why Amendment 3 Matters\n\nFirst paragraph.\n\nSecond paragraph.';
  const post = blog.fileToPost({ name: 'Amendment 3.docx', createdTime: '2026-12-01T03:00:00Z' }, md, '2026-12-20');
  assert.equal(post.title, 'Why Amendment 3 Matters'); // first short line when there's no Title style
  assert.equal(post.date, '2026-11-30'); // Eastern time
  assert.match(post.content, /^First paragraph/);
  assert.equal(blog.fileToPost({ name: 'Later.docx' }, 'Later post\n\nJan 5, 2027\n\nBody text here.', '2026-12-20'), null);
});

test('a Word post never replaces a sheet post with the same address', () => {
  const before = blog.warnings.length;
  const posts = blog.rowsToPosts([row({ Slug: 'same' })].map((r) => ({ ...r, __order: Object.keys(r) })), '2026-06-01', [
    { title: 'From Word', headline: 'From Word', slug: 'same', content: 'Word', date: '2026-05-02', excerpt: '', image: '', category: "Scott's Blog", author: 'Scott Farrell' },
    { title: 'Only Word', headline: 'Only Word', slug: 'only-word', content: 'Word', date: '2026-05-03', excerpt: '', image: '', category: "Scott's Blog", author: 'Scott Farrell' },
  ]);
  assert.deepEqual(posts.map((p) => p.slug), ['only-word', 'same']);
  assert.equal(posts[1].content, 'Hello');
  assert.match(blog.warnings.slice(before).join('\n'), /same web address/);
});
