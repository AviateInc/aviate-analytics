export async function GET(request:Request){
  if(process.env.DATA_MODE!=='demo'||!process.env.API_URL||!process.env.API_TOKEN) return Response.json({error:'Demo API not configured'}, {status:503});
  const url=new URL('/api/v1/analytics',process.env.API_URL);
  const params=new URL(request.url).searchParams;
  url.searchParams.set('from',params.get('from')??'');url.searchParams.set('to',params.get('to')??'');
  try {
    const result=await fetch(url,{headers:{Authorization:`Bearer ${process.env.API_TOKEN}`},cache:'no-store',signal:AbortSignal.timeout(8000)});
    return new Response(await result.text(),{status:result.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  } catch { return Response.json({error:'Analytics API unavailable'},{status:503}); }
}
