const fs=require('node:fs');
const {checked,boxofficeData}=require('./boxoffice-report.cjs');
const {SEAT_DATES,imageFile}=require('./seat-dates.cjs');
async function sendReports(items,env=process.env){
  const to=String(env.DADA_REPORT_MAIL_TO||'').trim();
  if(to.toLowerCase()!=='sathvikmarpuri9@gmail.com')throw Error('Report recipient must match the approved address');
  if(!Array.isArray(items)||!items.length||items.length>2)throw Error('One or two dated reports required');
  const seen=new Set();
  const reports=items.map(({data,png})=>{
    if(!SEAT_DATES.includes(data.showDate)||seen.has(data.showDate)||data.report?.snapshotAt!==data.checkedAt||data.report?.imageFile!==imageFile(data.showDate))throw Error('Report and seat snapshot do not match');seen.add(data.showDate);
    const image=fs.readFileSync(png);if(image.length>10*1024*1024||!image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid report image');
    return {data,image,totals:boxofficeData(data).totals,cid:'dada-'+data.showDate};
  });
  const port=Number(env.DADA_REPORT_SMTP_PORT||587),dates=reports.map(r=>'Dec '+r.data.showDate.slice(8)).join(' & ');
  const transport=require('nodemailer').createTransport({host:env.DADA_REPORT_SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:{user:env.DADA_REPORT_SMTP_USER,pass:env.DADA_REPORT_SMTP_PASS},connectionTimeout:20000,socketTimeout:30000,logger:false,debug:false});
  const subject=`Dada USA Boxoffice | ${dates} | ${checked(reports.at(-1).data.checkedAt)}`;
  try{
    const text=reports.map(r=>`${r.data.showDate} shows\nChecked at: ${checked(r.data.checkedAt)}\n${r.totals.known}/${r.totals.shows} shows have seat data.`).join('\n\n');
    const html=reports.map(r=>`<h2>${r.data.showDate} shows</h2><p>Checked at: ${checked(r.data.checkedAt)}</p><img src="cid:${r.cid}" alt="Dada dated USA boxoffice report" style="max-width:100%;height:auto">`).join('');
    const result=await transport.sendMail({from:env.DADA_REPORT_MAIL_FROM,to,subject,text:text+'\n\nEstimates, not confirmed sales or revenue.',html:'<p>Estimates, not confirmed sales or revenue.</p>'+html,attachments:reports.map(r=>({filename:`Dada-USA-Boxoffice-${r.data.showDate}.png`,content:r.image,contentType:'image/png',cid:r.cid}))});
    if(!result.accepted.some(a=>String(a).toLowerCase()===to.toLowerCase()))throw Error('SMTP server did not accept the report recipient');
    console.log(JSON.stringify({reportEmailAccepted:true,messageId:result.messageId,snapshots:reports.map(r=>({showDate:r.data.showDate,checkedAt:r.data.checkedAt}))}));
  }finally{transport.close();}
}
const sendReport=(data,png,env)=>sendReports([{data,png}],env);
if(require.main===module){
  const source=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const items=Array.isArray(source.reports)?source.reports.map(r=>({data:JSON.parse(fs.readFileSync(r.filePath,'utf8')),png:r.assetPath})):[{data:source,png:process.argv[3]}];
  sendReports(items).catch(e=>{console.error(`Report email failed: ${e.code||'delivery error'}`);process.exitCode=1;});
}
module.exports={sendReport,sendReports};
