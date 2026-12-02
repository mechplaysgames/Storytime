/* The demo's sample library: public-domain classics with a year or so of reading history.
   Dates are worked out from today, so the calendar and stats always look current. */
window.STORYTIME_DEMO_SEED = () => {
  const day = (ago) => { const d = new Date(); d.setDate(d.getDate() - ago); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const at = (ago) => day(ago) + 'T19:30:00.000Z';
  const B = [
    // [id, title, author, year, pages, genre, status, rating, finished (days ago), extra]
    ['pp', 'Pride and Prejudice', 'Jane Austen', 1813, 432, 'Classics', 'read', 5, 40, { tags: ['favorites', 'reread'], moods: ['funny', 'hopeful'], pace: 'medium', reads: [{ s: day(1500), f: day(1480) }],
      thoughts: [{ id: 't1', text: '“It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.” Still the best first line.', at: at(52), p: 1 },
                 { id: 't2', text: 'Mr. Collins’s proposal is even funnier the second time around.', at: at(47), p: 31 }] }],
    ['emma', 'Emma', 'Jane Austen', 1815, 474, 'Classics', 'tbr', 0, null, {}],
    ['pers', 'Persuasion', 'Jane Austen', 1817, 249, 'Classics', 'read', 4.5, 210, { moods: ['emotional', 'reflective'], pace: 'slow' }],
    ['frank', 'Frankenstein', 'Mary Shelley', 1818, 280, 'Horror', 'read', 4, 300, { moods: ['dark', 'reflective'], pace: 'medium' }],
    ['drac', 'Dracula', 'Bram Stoker', 1897, 418, 'Horror', 'read', 4, 330, { tags: ['book club'], moods: ['dark', 'tense'], pace: 'medium' }],
    ['ssc', 'A Study in Scarlet', 'Arthur Conan Doyle', 1887, 176, 'Mystery & thriller', 'read', 4, 150, { series: 'Sherlock Holmes', seriesN: 1, moods: ['mysterious'], pace: 'fast' }],
    ['sof', 'The Sign of the Four', 'Arthur Conan Doyle', 1890, 160, 'Mystery & thriller', 'read', 3.5, 120, { series: 'Sherlock Holmes', seriesN: 2, moods: ['mysterious'], pace: 'fast' }],
    ['adv', 'The Adventures of Sherlock Holmes', 'Arthur Conan Doyle', 1892, 307, 'Mystery & thriller', 'read', 5, 75, { series: 'Sherlock Holmes', seriesN: 3, tags: ['favorites'], moods: ['mysterious', 'funny'], pace: 'fast' }],
    ['hound', 'The Hound of the Baskervilles', 'Arthur Conan Doyle', 1902, 256, 'Mystery & thriller', 'tbr', 0, null, { series: 'Sherlock Holmes', seriesN: 5 }],
    ['agg', 'Anne of Green Gables', 'L. M. Montgomery', 1908, 320, "Children's", 'read', 5, 20, { series: 'Anne of Green Gables', seriesN: 1, tags: ['favorites'], moods: ['hopeful', 'funny'], pace: 'medium',
      thoughts: [{ id: 't3', text: '“Isn’t it nice to think that tomorrow is a new day with no mistakes in it yet?”', at: at(25), p: 52 }] }],
    ['aoa', 'Anne of Avonlea', 'L. M. Montgomery', 1909, 296, "Children's", 'reading', 0, null, { series: 'Anne of Green Gables', seriesN: 2, started: day(9), progress: 142,
      log: [{ d: day(9), p: 8 }, { d: day(8), p: 15 }, { d: day(6), p: 24 }, { d: day(5), p: 30 }, { d: day(3), p: 38 }, { d: day(2), p: 44 }, { d: day(0), p: 48 }],
      sessions: [{ d: day(2), m: 35, p0: 110, p1: 130 }, { d: day(0), m: 20, p0: 130, p1: 142 }] }],
    ['aoi', 'Anne of the Island', 'L. M. Montgomery', 1915, 304, "Children's", 'tbr', 0, null, { series: 'Anne of Green Gables', seriesN: 3 }],
    ['moby', 'Moby-Dick', 'Herman Melville', 1851, 635, 'Classics', 'dnf', 0, null, { dnfWhy: 'Too many chapters about whales. Maybe next summer.', started: day(260), progress: 210 }],
    ['tm', 'The Time Machine', 'H. G. Wells', 1895, 118, 'Science fiction', 'read', 4, 180, { moods: ['adventurous', 'reflective'], pace: 'fast' }],
    ['wotw', 'The War of the Worlds', 'H. G. Wells', 1898, 192, 'Science fiction', 'read', 4, 170, { moods: ['tense', 'dark'], pace: 'fast' }],
    ['lw', 'Little Women', 'Louisa May Alcott', 1868, 759, 'Classics', 'read', 5, 260, { moods: ['emotional', 'hopeful'], pace: 'slow' }],
    ['je', 'Jane Eyre', 'Charlotte Brontë', 1847, 532, 'Classics', 'read', 5, 95, { tags: ['book club'], moods: ['emotional', 'mysterious'], pace: 'medium' }],
    ['wh', 'Wuthering Heights', 'Emily Brontë', 1847, 416, 'Classics', 'tbr', 0, null, {}],
    ['mm', 'Middlemarch', 'George Eliot', 1871, 880, 'Classics', 'unread', 0, null, {}],
    ['monte', 'The Count of Monte Cristo', 'Alexandre Dumas', 1844, 1276, 'Classics', 'lent', 5, 400, { lentTo: 'Sam', lentDue: day(6), moods: ['adventurous'], pace: 'medium' }],
    ['ge', 'Great Expectations', 'Charles Dickens', 1861, 505, 'Classics', 'read', 4, 230, { moods: ['reflective'], pace: 'slow' }],
    ['ttc', 'A Tale of Two Cities', 'Charles Dickens', 1859, 489, 'Classics', 'unread', 0, null, {}],
    ['dg', 'The Picture of Dorian Gray', 'Oscar Wilde', 1890, 254, 'Classics', 'read', 4.5, 60, { moods: ['dark', 'reflective'], pace: 'medium',
      thoughts: [{ id: 't4', text: '“The only way to get rid of a temptation is to yield to it.” Lord Henry gets all the best lines.', at: at(66), p: 15 }] }],
    ['alice', "Alice's Adventures in Wonderland", 'Lewis Carroll', 1865, 96, "Children's", 'read', 4, 140, { moods: ['funny', 'adventurous'], pace: 'fast' }],
    ['oz', 'The Wonderful Wizard of Oz', 'L. Frank Baum', 1900, 154, "Children's", 'wishlist', 0, null, {}],
    ['ti', 'Treasure Island', 'Robert Louis Stevenson', 1883, 292, 'Classics', 'read', 4, 110, { moods: ['adventurous'], pace: 'fast' }],
    ['sg', 'The Secret Garden', 'Frances Hodgson Burnett', 1911, 331, "Children's", 'interested', 0, null, {}],
    ['med', 'Meditations', 'Marcus Aurelius', 180, 254, 'Self-help & psychology', 'read', 4.5, 15, { tags: ['reread'], moods: ['reflective'], pace: 'slow' }],
    ['oos', 'On the Origin of Species', 'Charles Darwin', 1859, 502, 'Science & nature', 'tbr', 0, null, {}],
    ['gg', 'The Great Gatsby', 'F. Scott Fitzgerald', 1925, 180, 'Literary fiction', 'read', 4.5, 5, { moods: ['emotional', 'reflective'], pace: 'fast' }],
    ['wp', 'War and Peace', 'Leo Tolstoy', 1869, 1225, 'Historical fiction', 'tbr', 0, null, {}]
  ];
  const docs = {};
  B.forEach(([id, title, author, year, pages, genre, status, rating, fin, x], i) => {
    const b = { title, author, year, pages, genre, status, format: i % 3 ? 'Paperback' : 'Hardcover', added: at(420 - i * 9), progress: 0, mode: 'pages', meta: 'done', ...x };
    if (rating) b.rating = rating;
    if (fin != null) {
      b.finished = day(fin); b.started = b.started || day(fin + Math.max(4, Math.round(pages / 40)));
      if (!b.log) b.log = [{ d: day(fin + Math.round(pages / 80)), p: 50 }, { d: b.finished, p: 100 }];
    }
    docs['books/demo-' + id] = b;
  });
  // the to-read queue, in order
  ['emma', 'hound', 'aoi', 'wh', 'oos', 'wp'].forEach((id, i) => { docs['books/demo-' + id].queue = i + 1; });
  const yr = String(new Date().getFullYear());
  docs['meta/goals'] = { [yr]: 24 };
  docs['meta/top5'] = { all: [
    { id: 'demo-pp', why: 'Sharp, funny, and better every time.' },
    { id: 'demo-agg', why: 'Pure comfort.' },
    { id: 'demo-je', why: 'The first book that kept me up all night.' },
    { id: 'demo-adv', why: 'Short, clever and endlessly rereadable.' },
    { id: 'demo-lw', why: 'Jo March forever.' }
  ], years: {} };
  docs['meta/name'] = { name: 'Storytime demo' };
  return docs;
};
