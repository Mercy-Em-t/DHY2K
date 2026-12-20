import { createAppServer } from './app.js';

const PORT = Number(process.env.PORT || 4174);
const DB_PATH = process.env.DATABASE_PATH || 'dollhouse.sqlite';

const app = createAppServer({
  dbPath: DB_PATH,
  serveStatic: true,
});

app.listen(PORT).then(({ url }) => {
  console.log(`dollhouse Y2K API + static server listening on ${url} (db: ${DB_PATH})`);
});
