import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db, pool } from '../db/client';
import { opportunities } from '../db/schema';
import { buildAnalytics } from './analytics';
import { cacheGet, cacheSet } from './cache';
const token=process.env.API_TOKEN;
if(process.env.DATA_MODE!=='demo'||!token||token.length<24) throw new Error('Demo mode and an API token of at least 24 characters are required. Live data is disabled.');
const dates=z.object({from:z.iso.date(),to:z.iso.date()}).refine(v=>v.from<=v.to,'Invalid date range');
const server=createServer(async(req,res)=>{
  const send=(status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try {
    const url=new URL(req.url??'/', 'http://localhost');
    if(req.method!=='GET') return send(405,{error:'Method not allowed'});
    if(url.pathname==='/health'){await pool.query('SELECT 1');return send(200,{status:'ok',mode:'demo'});}
    const got=Buffer.from(req.headers.authorization??''); const expected=Buffer.from(`Bearer ${token}`);
    if(got.length!==expected.length||!timingSafeEqual(got,expected)) return send(401,{error:'Unauthorized'});
    if(url.pathname!=='/api/v1/analytics') return send(404,{error:'Not found'});
    const parsed=dates.safeParse({from:url.searchParams.get('from'),to:url.searchParams.get('to')});
    if(!parsed.success) return send(400,{error:'Invalid date range'});
    const {from,to}=parsed.data;
    const key=`aviate:demo:v1:analytics:${from}:${to}`;
    const cached=await cacheGet(key);if(cached) return send(200,JSON.parse(cached));
    const data=buildAnalytics(await db.select().from(opportunities),from,to);
    await cacheSet(key,JSON.stringify(data)); return send(200,data);
  } catch(error) { console.error('Request failed',error instanceof Error?error.message:'unknown'); return send(503,{error:'Analytics temporarily unavailable'}); }
});
server.listen(Number(process.env.API_PORT??4000),process.env.API_HOST??'127.0.0.1',()=>console.log('Demo analytics API listening'));
