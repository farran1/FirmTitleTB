# Firm Title TB blog

The blog at <https://firmtitletb.com/blog> is written in a Google Sheet. A GitHub
Actions workflow (`.github/workflows/generate-blog.yml`) reads the sheet every hour
from 6 AM to 11 PM Eastern, rebuilds the blog pages with `generate-blog.js`, and
publishes them. To publish right away, open the repository's **Actions** tab,
choose **Generate Blog from Google Sheet**, and click **Run workflow**.

## Writing a post

One row per post. Row 1 holds the column names; the columns can be in any order.

| Column    | Required | Notes |
|-----------|----------|-------|
| Title     | yes      | The headline Google shows. If it's just a label (lowercase, a repeat like "Development Update", or a closing without an address), the blog uses the post's first line as the headline instead. |
| Slug      | yes      | The web address: `closing-costs-explained` becomes `/blog/closing-costs-explained`. Letters, numbers and dashes. Don't change it after publishing, or old links break. |
| Content   | yes*     | The post. A blank line starts a new paragraph. `**bold**`, `[link text](https://…)`, plain `https://` links, `## Heading` and `- ` bullet lines all work. *Not needed when the row has a Doc link.* |
| Doc       | no       | Link to a Google Doc that holds the post. When it's filled in, the website reads the post from the Doc, keeping its headings, bold, italics, bullet and numbered lists and links, and ignores Content. The Doc's first line in the *Title* or *Heading 1* style becomes the headline. The Doc must be shared as *Anyone with the link → Viewer* (or, once the service account below is set up, shared with it). |
| Date      | yes      | Publish date. A future date schedules the post: it goes live that morning. |
| Published | yes      | Tick the checkbox (or type TRUE) to publish. Untick to take a post down. |
| Excerpt   | no       | One or two sentences shown on the blog page and in Google and social previews. |
| Image     | no       | An `https://` image link. Google Drive share links work if the image is shared publicly. |
| Category  | no       | Topic filter on the blog page. If left blank, posts are sorted automatically into *Recent Closings*, *Tampa Bay Development*, *Firm News* or *Tips & Insights*. |
| Author    | no       | Defaults to Firm Title TB. |

Closing posts that start with `CLOSED`, then an address line (the 📍 is optional), a `$price` line
and a `beds | baths | sqft` line get a listing card and a price cover automatically.
Posts without an Image get a branded cover built from the post.

Deleting a row, or unticking **Published**, removes the post on the next run. As a
safety net, a run that would remove more than half the posts stops instead; if that
is really what you want, use **Run workflow** with *Allow removing more than half
of the live posts* ticked.

## Long posts from Word (Scott's Blog)

Long posts don't go in the sheet. Scott writes them in Word and saves them in Google Drive:

- **Blog Posts** folder: drafts. Nothing here is published.
- **Blog Posts → Publish** folder: every Word file (`.docx`) here is a live post.

To publish, move the file into **Publish**. To take a post down, move it out. To fix a
typo, open the file from Drive (or the synced folder), edit, save. Changes go live at the
next hourly run.

How the website reads a Word file:

| Post detail | Comes from |
|-------------|------------|
| Headline    | The line in Word's **Title** style. Without one, the first short line. |
| Web address | The file name: `Lady Bird Deed.docx` → `/blog/lady-bird-deed`. Don't rename a live post's file, or old links break. |
| Date        | A date line right under the headline (`Dec 17, 2026`, optionally `· Scott`), which is then hidden. Without one, the day the file was added to Drive. A future date schedules the post. |
| Formatting  | Heading 1/2/3 styles become headings, and a short bold line on its own becomes a heading too. Bold, italics, bullet and numbered lists and links are kept. Pictures are not. |
| Category / author | *Scott's Blog* / *Scott Farrell*. |

If a Word post and a sheet row have the same web address, the sheet post wins and the run
shows a warning. A sheet row can also point at a Google Doc instead of using Content:
put the Doc's link in a **Doc** column.

### One-time setup for the Word folder

1. Do **step 2** of the next section (the read-only service account), including
   enabling the **Google Drive API**, and share the sheet with the service account.
   Once the service account secret exists the sheet is read through it, so the sheet
   *must* be shared with it or publishing stops.
2. In Google Drive, create **Blog Posts**, and inside it **Publish**. Share **Blog
   Posts** with the service account's email as a **Viewer** (Publish inherits it).
3. Open **Publish** and copy the ID from the address bar (the part after
   `/folders/`). In GitHub, add it as an Actions secret named `GOOGLE_BLOG_FOLDER_ID`.
4. On Scott's computer, install **Google Drive for desktop** and sign in. Drive then
   appears as a drive in Word's **Save As** window, so he can save straight into
   **Blog Posts** without opening a browser.
5. Run the workflow once (**Run workflow**) and check the run log for
   `Found N published Word posts`.

## Who can write, edit and delete posts

Anyone who can **edit the Google Sheet** can publish, change or delete posts, so the
sheet's sharing list is the access list. To keep that to Firm Title TB staff:

1. **Share the sheet only with named staff as Editors.** In the sheet, click
   **Share**. Under *General access*, choose **Restricted**, not "Anyone with the
   link". Remove anyone who shouldn't post.
2. **Let the website read the sheet privately** with a read-only Google service
   account, so drafts are never visible to the public:
   1. In [Google Cloud Console](https://console.cloud.google.com/), create (or pick)
      a project and enable the **Google Sheets API** and the **Google Drive API** (the Drive API lets it read posts kept in Google Docs).
   2. Under **IAM & Admin → Service Accounts**, create a service account (no roles
      needed). Open it, go to **Keys → Add key → Create new key → JSON**, and
      download the file.
   3. In the sheet, click **Share** and add the service account's email
      (`…@….iam.gserviceaccount.com`) as a **Viewer**. Viewer is read-only: the
      website can never change the sheet. Do the same for the Drive folder that holds
      the post Docs.
   4. In GitHub, go to **Settings → Secrets and variables → Actions** and add a
      secret named `GOOGLE_SERVICE_ACCOUNT_JSON` containing the whole JSON file.
      `GOOGLE_SHEET_ID` (and optionally `GOOGLE_SHEET_NAME`) stay as they are.
   5. Run the workflow once to confirm it works, then make sure the sheet's
      *General access* is **Restricted**.
3. **Limit who can change the website code.** Only people with write access to
   this GitHub repository can change how the blog is built. Review the list under
   **Settings → Collaborators**.

Until step 2 is done, the workflow reads the sheet through its public link and the
run log shows a warning saying so.

**Audit trail:** Google Sheets keeps a full edit history (**File → Version
history**), showing who changed what. Each automatic website update is also
recorded as a commit listing the posts that were added, updated or removed.

## Working on the generator

```bash
node --test scripts/generate-blog.test.js
```

To preview locally without the sheet, put rows in a JSON file (an array of objects
keyed by column name) and run:

```bash
BLOG_SOURCE_FILE=posts.json node scripts/generate-blog.js
python3 -m http.server 8000
```

Then open <http://localhost:8000/blog/>. Styles live in `scripts/blog.css`; the
generator copies them to `/blog/blog.css`.
