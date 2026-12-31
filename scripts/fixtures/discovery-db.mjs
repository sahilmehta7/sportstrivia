/**
 * Disposable, local-only PostgreSQL-compatible fixture.
 * PGlite is PostgreSQL compiled to WASM; socket multiplexing is not native
 * multi-session concurrency. Never use this service for production.
 */
import { execFileSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const port = Number(process.env.FIXTURE_DB_PORT || 55439);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error("FIXTURE_DB_PORT must be a valid unprivileged port");
}
const url = `postgresql://fixture:fixture@127.0.0.1:${port}/postgres?sslmode=disable`;
// Derive the current schema without connecting to any database.
const ddl = execFileSync(process.execPath, [
  "node_modules/prisma/build/index.js", "migrate", "diff",
  "--from-empty", "--to-schema", "prisma/schema.prisma", "--script",
], { encoding: "utf8", env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url } });
const db = await PGlite.create();
await db.exec(ddl);
await db.exec(`
  ALTER TABLE "Topic" ADD COLUMN fts tsvector GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(name,'') || ' ' || coalesce(slug,'') || ' ' || coalesce(description,''))
  ) STORED;
  CREATE INDEX fixture_topic_fts ON "Topic" USING GIN (fts);
  CREATE TABLE "DiscoveryFixtureMarker" (name text PRIMARY KEY);
  INSERT INTO "DiscoveryFixtureMarker" VALUES ('sportstrivia-discovery-fixture');
  INSERT INTO "Topic" (id,name,slug,"schemaType","parentId",level,"description","displayEmoji","seoKeywords","schemaSameAs","alternateNames","updatedAt") VALUES
    ('sports','Sports','sports','NONE',NULL,0,'All sports',NULL,'{}','{}','{}',NOW()),
    ('general','General','general','NONE',NULL,0,'Mixed sports challenges',NULL,'{}','{}','{}',NOW()),
    ('cricket','Cricket','cricket','SPORT','sports',1,'Test cricket, IPL and international cricket','🏏','{}','{}','{}',NOW()),
    ('football','Football','football','SPORT','sports',1,'Clubs, players and international football','⚽','{}','{}','{}',NOW()),
    ('tennis','Tennis','tennis','SPORT',NULL,0,'Grand Slams and tennis history','🎾','{}','{}','{}',NOW()),
    ('badminton','Badminton','badminton','NONE','sports',1,'Badminton history and champions','🏸','{}','{}','{}',NOW()),
    ('nfl','American Football','american-football','SPORT','sports',1,'NFL history and teams','🏈','{}','{}','{}',NOW()),
    ('club','Example FC','example-fc','SPORTS_TEAM','sports',1,'Club fixture',NULL,'{}','{}','{}',NOW()),
    ('ipl','IPL','ipl','SPORTS_EVENT','cricket',2,'Indian Premier League',NULL,'{}','{}','{}',NOW()),
    ('finals','IPL Finals','ipl-finals','NONE','ipl',3,'Title deciders',NULL,'{}','{}','{}',NOW());
  UPDATE "Topic" SET "schemaCanonicalUrl"='https://en.wikipedia.org/wiki/Cricket' WHERE id='cricket';
  INSERT INTO "Quiz" (id,title,slug,description,sport,"status","isPublished","duration","seoKeywords","updatedAt","isFeatured") VALUES
    ('cricket-config','Cricket Captains','cricket-captains','Test your knowledge of captaincy and memorable matches.','Cricket','PUBLISHED',true,300,'{}',NOW(),true),
    ('cricket-pool','IPL Finals: The Deciders','ipl-finals-deciders','How well do you remember the IPL title deciders?','Cricket','PUBLISHED',true,420,'{}',NOW(),true),
    ('cricket-overlap','Cricket Records','cricket-records','A challenge about records across eras.','Cricket','PUBLISHED',true,360,'{}',NOW(),false),
    ('cricket-tag','Cricket: Turning Points','cricket-turning-points','Explore moments that changed the game.','Cricket','PUBLISHED',true,300,'{}',NOW(),false),
    ('child-tag','IPL Trivia','ipl-trivia','A quiz tagged to the IPL only.','Cricket','PUBLISHED',true,300,'{}',NOW(),false),
    ('football-a','The European Cup','european-cup','Test your knowledge of European club football.','Football','PUBLISHED',true,360,'{}',NOW(),true),
    ('football-b','World Cup Legends','world-cup-legends','The greatest stories from international football.','Soccer','PUBLISHED',true,300,'{}',NOW(),false),
    ('football-c','Premier League History','premier-league-history','From iconic matches to the clubs that shaped the league.','Football (Soccer)','PUBLISHED',true,300,'{}',NOW(),false),
    ('nfl-a','Super Bowl History','super-bowl-history','Test your knowledge of American football.','American Football','PUBLISHED',true,300,'{}',NOW(),false),
    ('tennis-a','Grand Slam Champions','grand-slam-champions','A challenge on tennis champions.','Tennis','PUBLISHED',true,240,'{}',NOW(),false),
    ('badminton-a','Badminton Champions','badminton-champions','A quiz for badminton fans.','Badminton','PUBLISHED',true,240,'{}',NOW(),false),
    ('draft','Draft Cricket Quiz','draft-cricket','Not yet published.','Cricket','DRAFT',false,300,'{}',NOW(),false),
    ('scheduled','Scheduled Cricket Quiz','scheduled-cricket','Not available yet.','Cricket','PUBLISHED',true,300,'{}',NOW(),false),
    ('expired','Expired Cricket Quiz','expired-cricket','No longer available.','Cricket','PUBLISHED',true,300,'{}',NOW(),false);
  UPDATE "Quiz" SET "startTime"=NOW()+INTERVAL '30 days' WHERE id='scheduled';
  UPDATE "Quiz" SET "endTime"=NOW()-INTERVAL '30 days' WHERE id='expired';
  INSERT INTO "QuizTopicConfig" (id,"quizId","topicId",difficulty,"questionCount") VALUES
    ('c1','cricket-config','cricket','MEDIUM',1),
    ('c2','cricket-overlap','cricket','MEDIUM',1),
    ('c3','cricket-overlap','ipl','MEDIUM',1),
    ('c4','football-a','football','MEDIUM',1),
    ('c5','football-b','football','MEDIUM',1),
    ('c6','football-c','football','MEDIUM',1),
    ('c7','nfl-a','nfl','MEDIUM',1),
    ('c8','tennis-a','tennis','MEDIUM',1),
    ('c9','badminton-a','badminton','MEDIUM',1),
    ('c10','draft','cricket','MEDIUM',1),
    ('c11','scheduled','cricket','MEDIUM',1),
    ('c12','expired','cricket','MEDIUM',1);
  INSERT INTO "Question" (id,"topicId","questionText","updatedAt") VALUES
    ('q1','finals','Fixture question one',NOW()),
    ('q2','finals','Fixture question two',NOW());
  INSERT INTO "QuizQuestionPool" (id,"quizId","questionId","order") VALUES
    ('p1','cricket-pool','q1',1),('p2','cricket-overlap','q1',1),('p3','cricket-overlap','q2',2);
  INSERT INTO "QuizTag" (id,name,slug) VALUES ('tag-cricket','Cricket','cricket'),('tag-ipl','IPL','ipl');
  INSERT INTO "QuizTagRelation" (id,"quizId","tagId") VALUES
    ('r1','cricket-tag','tag-cricket'),('r2','child-tag','tag-ipl');
  INSERT INTO "Level" (level,"pointsRequired","updatedAt") VALUES (1,0,NOW()),(2,100,NOW());
  INSERT INTO "Tier" (name,slug,"startLevel","endLevel","order","updatedAt") VALUES ('Rookie','rookie',1,2,1,NOW());
`);

const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 32 });
await server.start();
console.log(`Disposable discovery fixture ready: ${url}`);
console.log("Stop with Ctrl-C; all fixture data is in memory.");
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await server.stop();
  await db.close();
}
process.on("SIGINT", () => void close());
process.on("SIGTERM", () => void close());
