import {DurableObject} from 'cloudflare:workers';
import {ItalyImport} from './italy-import.mjs';

// The single writer is only reachable by private binding. No HTTP endpoint
// in the application may perform an import. Each call contains <=32 rows.
export class ItalyRefresh extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.importer=new ItalyImport(env.DB_ITALIE);
    this.queue=Promise.resolve();
  }
  serialize(work){
    const pending=this.queue.then(work);
    this.queue=pending.catch(()=>{});
    return pending;
  }
  initialize(){return this.serialize(()=>this.importer.initialize());}
  begin(data){return this.serialize(()=>this.importer.begin(data));}
  append(data){return this.serialize(()=>this.importer.append(data));}
  publish(run){return this.serialize(()=>this.importer.publish(run));}
}
