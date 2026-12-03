-- Optional bookmark id in the page that a decision points to (for example a heading or section id).
ALTER TABLE decisions ADD COLUMN section_id TEXT;
