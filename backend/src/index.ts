import { createDatabase } from './db.ts';
import { createAppServer } from './server.ts';
import { PipelineService } from './services/pipeline.ts';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT ?? 4000);

const db = createDatabase();
const service = new PipelineService(db);
const server = createAppServer(service);

server.listen(PORT, HOST, () => {
  console.log(`OutreachFlow API listening on http://${HOST}:${PORT}`);
});
