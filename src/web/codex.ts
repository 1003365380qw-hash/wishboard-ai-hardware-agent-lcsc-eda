import {parentPort,workerData} from "node:worker_threads";
import {RevisionConflict,submitConfigured} from "../wish/store.ts";

const {project,text,unlock,version,options}=workerData;
try {
  parentPort!.postMessage(await submitConfigured(project,text,"codex",unlock,version,options));
} catch(error) {
  if(!(error instanceof RevisionConflict)) throw error;
  parentPort!.postMessage({conflict:error.message});
}
