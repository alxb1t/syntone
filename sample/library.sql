BEGIN TRANSACTION;
CREATE TABLE categories (
        name TEXT NOT NULL PRIMARY KEY,
        hue INTEGER NOT NULL,
        position INTEGER NOT NULL UNIQUE
    ) STRICT;
INSERT INTO "categories" VALUES('Electronic',200,1);
INSERT INTO "categories" VALUES('Classical',25,2);
INSERT INTO "categories" VALUES('Cinematic',285,3);
CREATE TABLE meta (schema_version INTEGER NOT NULL) STRICT;
INSERT INTO "meta" VALUES(2);
CREATE TABLE moods (
        name TEXT NOT NULL PRIMARY KEY,
        position INTEGER NOT NULL UNIQUE
    ) STRICT;
INSERT INTO "moods" VALUES('Calm',1);
INSERT INTO "moods" VALUES('Steady',2);
INSERT INTO "moods" VALUES('Driving',3);
CREATE TABLE player (
        id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
        favourites INTEGER NOT NULL DEFAULT 0 CHECK (favourites IN (0, 1)),
        category TEXT REFERENCES categories (name),
        mood TEXT REFERENCES moods (name),
        pulse TEXT NOT NULL DEFAULT 'Medium' CHECK (pulse IN ('Off', 'Low', 'Medium', 'High')),
        CHECK (NOT favourites OR (category IS NULL AND mood IS NULL))
    ) STRICT;
INSERT INTO "player" VALUES(1,0,'Electronic',NULL,'High');
CREATE TABLE presets (
        name TEXT NOT NULL PRIMARY KEY,
        prompt TEXT NOT NULL,
        category TEXT NOT NULL REFERENCES categories (name),
        mood TEXT NOT NULL REFERENCES moods (name),
        tempo REAL NOT NULL,
        length REAL NOT NULL
    ) STRICT;
INSERT INTO "presets" VALUES('Glass grid','soft steady kick, warm pads, no vocals','Electronic','Steady',120.0,300.0);
CREATE TABLE tracks (
        id TEXT NOT NULL PRIMARY KEY CHECK (
            id GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]-?*'
            AND id NOT GLOB '*[^a-z0-9-]*'
        ),
        name TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL REFERENCES categories (name),
        mood TEXT NOT NULL REFERENCES moods (name),
        preset TEXT,
        prompt TEXT NOT NULL,
        seed INTEGER NOT NULL,
        model TEXT NOT NULL,
        asked_tempo REAL NOT NULL,
        asked_length REAL NOT NULL,
        made_at TEXT NOT NULL CHECK (made_at IS strftime('%Y-%m-%dT%H:%M:%SZ', made_at)),
        length REAL,
        sample_rate INTEGER,
        loudness REAL,
        tempo REAL,
        first_beat REAL,
        beats TEXT,
        beat_fit REAL,
        CHECK ((length IS NULL) = (sample_rate IS NULL) AND (length IS NULL) = (beats IS NULL))
    ) STRICT;
INSERT INTO "tracks" VALUES('20260301-090000-electronic','Pearl Fountain','Electronic','Steady','Glass grid','soft steady kick, warm pads, no vocals',1000,'synthesised',120.0,12.0,'2026-03-01T09:00:00Z',12.0,48000,-14.0,120.0,0.25,'[0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75, 5.25, 5.75, 6.25, 6.75, 7.25, 7.75, 8.25, 8.75, 9.25, 9.75, 10.25, 10.75, 11.25, 11.75]',0.0);
INSERT INTO "tracks" VALUES('20260301-090100-electronic','Faded Rainfall','Electronic','Steady','Glass grid','soft steady kick, warm pads, no vocals',1001,'synthesised',116.0,15.0,'2026-03-01T09:01:00Z',15.0,48000,-16.5,116.038,0.3021,'[0.3, 0.8442, 1.2947, 1.8834, 2.362, 2.8647, 3.442, 3.8852, 4.4516, 4.9705, 5.4362, 6.0279, 6.4868, 7.0155, 7.5741, 8.0189, 8.6017, 9.0947, 9.5821, 10.1676, 10.6141, 11.1675, 11.7021, 12.1576, 12.7485, 13.2188, 13.7316, 14.3024, 14.7451]',28.36);
INSERT INTO "tracks" VALUES('20260301-090200-classical','Tranquil Brook','Classical','Calm',NULL,'soft steady kick, warm pads, no vocals',1002,'synthesised',90.0,14.0,'2026-03-01T09:02:00Z',14.0,48000,-20.0,90.0,0.52,'[0.52, 1.1867, 1.8533, 2.52, 3.1867, 3.8533, 4.52, 5.1867, 5.8533, 6.52, 7.1867, 7.8533, 8.52, 9.1867, 9.8533, 10.52, 11.1867, 11.8533, 12.52, 13.1867]',0.03);
INSERT INTO "tracks" VALUES('20260301-090300-classical','Lone Lamp','Classical','Calm',NULL,'soft steady kick, warm pads, no vocals',1003,'synthesised',72.0,10.0,'2026-03-01T09:03:00Z',10.0,48000,-18.0,72.0,0.4,'[0.4, 1.2333, 2.0667, 2.9, 3.7333, 4.5667, 5.4, 6.2333, 7.0667, 7.9, 8.7333, 9.5667]',0.03);
INSERT INTO "tracks" VALUES('20260301-090400-electronic','Calm Thicket','Electronic','Driving','Glass grid','soft steady kick, warm pads, no vocals',1004,'synthesised',140.0,12.0,'2026-03-01T09:04:00Z',12.0,48000,-15.0,139.965,0.2096,'[0.21, 0.6656, 1.0273, 1.5274, 1.9173, 2.3314, 2.82, 3.1745, 3.6523, 4.0824, 4.4595, 4.9625, 5.3328, 5.7728, 6.2427, 6.5989, 7.0929, 7.4973, 7.8961, 8.3929, 8.7507, 9.2154, 9.6614, 10.0281, 10.5304, 10.9121, 11.3362, 11.8183]',27.97);
INSERT INTO "tracks" VALUES('20260301-090500-cinematic','Russet Embankment','Cinematic','Calm',NULL,'soft steady kick, warm pads, no vocals',1005,'synthesised',100.0,16.0,'2026-03-01T09:05:00Z',16.0,48000,-17.0,100.0,5.4,'[5.4, 6.0, 6.6, 7.2, 7.8, 8.4, 9.0, 9.6, 10.2, 10.8, 11.4, 12.0, 12.6, 13.2, 13.8, 14.4, 15.0, 15.6]',0.0);
INSERT INTO "tracks" VALUES('20260301-090600-cinematic','Glass Pier','Cinematic','Steady',NULL,'soft steady kick, warm pads, no vocals',1006,'synthesised',80.0,10.0,'2026-03-01T09:06:00Z',10.0,48000,-30.0,NULL,NULL,'[]',NULL);
CREATE TABLE verdicts (
        track TEXT NOT NULL PRIMARY KEY REFERENCES tracks (id) ON DELETE CASCADE,
        liked INTEGER NOT NULL DEFAULT 0 CHECK (liked IN (0, 1)),
        not_for_me_at TEXT CHECK (not_for_me_at IS strftime('%Y-%m-%dT%H:%M:%SZ', not_for_me_at)),
        heard INTEGER NOT NULL DEFAULT 0 CHECK (heard IN (0, 1)),
        own_name TEXT CHECK (trim(own_name) <> '')
    ) STRICT;
INSERT INTO "verdicts" VALUES('20260301-090000-electronic',0,NULL,1,NULL);
INSERT INTO "verdicts" VALUES('20260301-090100-electronic',1,NULL,1,NULL);
INSERT INTO "verdicts" VALUES('20260301-090200-classical',0,NULL,1,'Rain on the roof');
INSERT INTO "verdicts" VALUES('20260301-090300-classical',0,'2026-03-02T12:00:00Z',1,NULL);
INSERT INTO "verdicts" VALUES('20260301-090400-electronic',1,NULL,1,NULL);
COMMIT;
