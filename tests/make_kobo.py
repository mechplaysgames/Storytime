"""Makes a pretend Kobo's database for the tests: windows/testdata/kobo/.kobo/KoboReader.sqlite, laid
out as a Kobo's (its content and Bookmark tables, with their real column names), and a second one in
windows/testdata/kobo-wal whose latest changes are still in its -wal file, as on a Kobo just plugged in.

usage: python3 tests/make_kobo.py"""
import os
import shutil
import sqlite3
import sys

if any(a in ("-h", "--help") for a in sys.argv[1:]):
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = ("ContentID TEXT NOT NULL, ContentType TEXT NOT NULL, MimeType TEXT NOT NULL, BookID TEXT, BookTitle TEXT, ImageId TEXT, "
           "Title TEXT COLLATE NOCASE, Attribution TEXT COLLATE NOCASE, Description TEXT, DateCreated TEXT, ShortCoverKey TEXT, "
           "adobe_location TEXT, Publisher TEXT, IsEncrypted BOOL, DateLastRead TEXT, FirstTimeReading BOOL, ChapterIDBookmarked TEXT, "
           "ParagraphBookmarked INTEGER, BookmarkWordOffset INTEGER, NumShortcovers INTEGER, VolumeIndex INTEGER, ___NumPages INTEGER, "
           "ReadStatus INTEGER, ___SyncTime TEXT, ___UserID TEXT NOT NULL, PublicationId TEXT, ___FileOffset INTEGER, ___FileSize INTEGER, "
           "___PercentRead INTEGER, ___ExpirationStatus INTEGER, FavouritesIndex INTEGER NOT NULL DEFAULT -1, Accessibility INTEGER DEFAULT 1, "
           "ContentURL TEXT, Language TEXT, BookshelfTags TEXT, IsDownloaded BIT NOT NULL DEFAULT 1, FeedbackType INTEGER DEFAULT 0, "
           "AverageRating INTEGER DEFAULT 0, Depth INTEGER, PageProgressDirection TEXT, InWishlist TEXT NOT NULL DEFAULT 'FALSE', "
           "ISBN TEXT, WishlistedDate TEXT DEFAULT '0000-00-00T00:00:00.000', FeedbackTypeSynced INTEGER DEFAULT 0, "
           "IsSocialEnabled TEXT NOT NULL DEFAULT 'TRUE', EpubType INTEGER DEFAULT -1, Monetization INTEGER DEFAULT 2, ExternalId TEXT, "
           "Series TEXT, SeriesNumber TEXT, Subtitle TEXT, WordCount INTEGER DEFAULT -1, Fallback TEXT, RestOfBookEstimate INTEGER, "
           "CurrentChapterEstimate INTEGER, CurrentChapterProgress FLOAT, PocketStatus INTEGER DEFAULT 0, UnsyncedPocketChanges TEXT, "
           "ImageUrl TEXT, DateAdded TEXT, WorkId TEXT, Properties TEXT, RenditionSpread TEXT, RatingCount INTEGER DEFAULT 0, "
           "ReviewsSyncDate TEXT, MediaOverlay TEXT, MediaOverlayType TEXT, RedirectPreviewUrl BOOL, PreviewFileSize INTEGER, "
           "EntitlementId TEXT, CrossRevisionId TEXT, DownloadUrl BOOL, ReadStateSynced BOOL DEFAULT false, TimesStartedReading INTEGER, "
           "TimeSpentReading INTEGER, LastTimeStartedReading TEXT, LastTimeFinishedReading TEXT, ApplicableSubscriptions TEXT, "
           "ExternalIds TEXT, PurchaseRate TEXT, PRIMARY KEY (ContentID)")
BOOKMARK = ("BookmarkID TEXT NOT NULL, VolumeID TEXT NOT NULL, ContentID TEXT NOT NULL, StartContainerPath TEXT NOT NULL, "
            "StartContainerChildIndex INTEGER NOT NULL, StartOffset INTEGER NOT NULL, EndContainerPath TEXT NOT NULL, "
            "EndContainerChildIndex INTEGER NOT NULL, EndOffset INTEGER NOT NULL, Text TEXT, Annotation TEXT, ExtraAnnotationData BLOB, "
            "DateCreated TEXT, ChapterProgress REAL NOT NULL DEFAULT 0, Hidden BOOL NOT NULL DEFAULT 0, Version TEXT, DateModified TEXT, "
            "Creator TEXT, UUID TEXT, UserID TEXT, SyncTime TEXT, Published BIT DEFAULT false, ContextString TEXT, Type TEXT, "
            "PRIMARY KEY (BookmarkID)")


def book(db, cid, title, author, status, pct, secs=0, last="2026-11-30T21:04:11.000"):
    db.execute("INSERT INTO content (ContentID, ContentType, MimeType, Title, Attribution, ReadStatus, ___PercentRead, ___UserID, "
               "DateLastRead, TimeSpentReading, ISBN) VALUES (?, '6', 'application/epub+zip', ?, ?, ?, ?, 'adobe_user', ?, ?, '')",
               (cid, title, author, status, pct, last, secs))


def chapters(db, cid, n):  # a book's chapters are rows too (type 9), which aren't books
    for i in range(n):
        db.execute("INSERT INTO content (ContentID, ContentType, MimeType, Title, ___UserID) VALUES (?, '9', 'application/xhtml+xml', ?, '')",
                   ("%s#(%d)OEBPS/c%d.xhtml" % (cid, i, i), "Chapter %d" % (i + 1)))


def mark(db, bid, cid, text, note=None, hidden=0, at="2026-11-29T10:00:00Z"):
    db.execute("INSERT INTO Bookmark (BookmarkID, VolumeID, ContentID, StartContainerPath, StartContainerChildIndex, StartOffset, "
               "EndContainerPath, EndContainerChildIndex, EndOffset, Text, Annotation, DateCreated, Hidden, Type) "
               "VALUES (?, ?, ?, 'span#kobo\\.1\\.1', 0, 0, 'span#kobo\\.1\\.2', 0, 5, ?, ?, ?, ?, 'highlight')",
               (bid, cid, cid + "#c1", text, note, at, hidden))


def fill(db):
    db.execute("CREATE TABLE content (%s)" % CONTENT)
    db.execute("CREATE TABLE Bookmark (%s)" % BOOKMARK)
    a = "file:///mnt/onboard/Storytime/Ada Testwright - The Lamp.epub"
    book(db, a, "The Lamp", "Ada Testwright", 2, 100, 7260)
    chapters(db, a, 40)
    b = "file:///mnt/onboard/Books/Moby Dick.epub"   # put on the Kobo by hand
    book(db, b, "Moby-Dick; or, The Whale", "Herman Melville", 1, 37, 3600)
    chapters(db, b, 140)
    book(db, "3f0b5bd6-0c0b-4d2a-9f39-2a2a6b3c9d10", "A Store Book", "Some Author", 0, 0)   # bought on the Kobo, never opened
    mark(db, "a1b2c3d4-0000-4000-8000-000000000001", a, "The lamp was lit.", "Lovely line", at="2026-11-28T09:00:00Z")
    mark(db, "a1b2c3d4-0000-4000-8000-000000000002", a, "Long " * 3000 + "end.")   # longer than a database page
    mark(db, "a1b2c3d4-0000-4000-8000-000000000003", a, "Taken back.", hidden=1)
    mark(db, "a1b2c3d4-0000-4000-8000-000000000004", b, "Call me Ishmael.")
    db.execute("INSERT INTO Bookmark (BookmarkID, VolumeID, ContentID, StartContainerPath, StartContainerChildIndex, StartOffset, "
               "EndContainerPath, EndContainerChildIndex, EndOffset, DateCreated) VALUES ('dogear-1', ?, ?, '', 0, 0, '', 0, 0, '2026-11-29')", (b, b))


def main():
    base = os.path.join(ROOT, "windows", "testdata", "kobo")
    shutil.rmtree(base, ignore_errors=True)
    os.makedirs(os.path.join(base, ".kobo"))
    os.makedirs(os.path.join(base, "Storytime"))
    with open(os.path.join(base, "Storytime", ".storytime.json"), "w") as f:
        f.write('{"Ada Testwright - The Lamp.epub": "demo-lamp"}')
    db = sqlite3.connect(os.path.join(base, ".kobo", "KoboReader.sqlite"))
    db.execute("PRAGMA page_size=1024")   # small pages, so the tables need more than one (and overflow pages)
    fill(db)
    db.commit()
    db.close()
    # the same, with a change still in the -wal file: Moby-Dick finished since
    wal = os.path.join(ROOT, "windows", "testdata", "kobo-wal")
    shutil.rmtree(wal, ignore_errors=True)
    os.makedirs(os.path.join(wal, ".kobo"))
    p = os.path.join(wal, ".kobo", "KoboReader.sqlite")
    shutil.copy(os.path.join(base, ".kobo", "KoboReader.sqlite"), p)
    db = sqlite3.connect(p)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA wal_autocheckpoint=0")
    db.execute("UPDATE content SET ReadStatus=2, ___PercentRead=100 WHERE Title LIKE 'Moby%'")
    db.commit()
    # copied while still open, before any checkpoint, as a Kobo unplugged mid-write might leave it
    shutil.copy(p, p + ".snap")
    shutil.copy(p + "-wal", p + ".snap-wal")
    db.close()
    os.replace(p + ".snap", p)
    os.replace(p + ".snap-wal", p + "-wal")
    for x in ("-shm",):
        if os.path.exists(p + x):
            os.remove(p + x)


if __name__ == "__main__":
    main()
