const fs=require('node:fs');
const {checked,boxofficeData}=require('./boxoffice-report.cjs');
async function sendReport(data,png,env=process.env){
  const to=String(env.DADA_REPORT_MAIL_TO||'').trim();
  if(to.toLowerCase()!=='sathvikmarpuri9@gmail.com')throw Error('Report recipient must match the approved address');
  if(data.report?.snapshotAt!==data.checkedAt)throw Error('Report and seat snapshot do not match');
  const image=fs.readFileSync(png);if(image.length>10*1024*1024||image.subarray(1,4).toString()!=='PNG')throw Error('Invalid report image');
  const port=Number(env.DADA_REPORT_SMTP_PORT||587);
  const transport=require('nodemailer').createTransport({host:env.DADA_REPORT_SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:{user:env.DADA_REPORT_SMTP_USER,pass:env.DADA_REPORT_SMTP_PASS},connectionTimeout:20000,socketTimeout:30000,logger:false,debug:false});
  const d=boxofficeData(data),subject=`Dada USA Boxoffice | Dec 23 | ${checked(data.checkedAt)}`;
  try{
    const result=await transport.sendMail({from:env.DADA_REPORT_MAIL_FROM,to,subject,text:`Dada December 23 USA boxoffice snapshot.\nChecked at: ${checked(data.checkedAt)}\n${d.totals.known}/${d.totals.shows} shows have seat data.\nThe attached image contains estimates, not confirmed sales or revenue.`,html:`<p>Dada December 23 USA boxoffice snapshot.</p><p>Checked at: ${checked(data.checkedAt)}</p><p>Estimates, not confirmed sales or revenue.</p><img src="cid:dada-boxoffice" alt="Dada USA boxoffice report" style="max-width:100%;height:auto">`,attachments:[{filename:'Dada-USA-Boxoffice.png',content:image,contentType:'image/png',cid:'dada-boxoffice'}]});
    if(!result.accepted.some(a=>String(a).toLowerCase()===to.toLowerCase()))throw Error('SMTP server did not accept the report recipient');
    console.log(JSON.stringify({reportEmailAccepted:true,messageId:result.messageId,snapshotAt:data.checkedAt}));
  }finally{transport.close();}
}
if(require.main===module)sendReport(JSON.parse(fs.readFileSync(process.argv[2],'utf8')),process.argv[3]).catch(e=>{console.error(`Report email failed: ${e.code||'delivery error'}`);process.exitCode=1;});
module.exports={sendReport};
