const SEAT_DATES=['2026-12-23','2026-12-24'];
function seatFile(date){if(!SEAT_DATES.includes(date))throw Error('Unsupported seat date');return `dada-seats-${date}.json`;}
function inventoryFile(date){seatFile(date);return date==='2026-12-23'?'dada.json':`dada-${date}.json`;}
function imageFile(date){seatFile(date);return date==='2026-12-23'?'dada-boxoffice-latest.png':`dada-boxoffice-${date}.png`;}
function seatWindow(date){seatFile(date);const next=new Date(date+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);return {start:date+'T00:00:00',end:next.toISOString().slice(0,10)+'T04:00:00',stopAt:next.toISOString().slice(0,10)+'T14:00:00Z'};}
module.exports={SEAT_DATES,seatFile,inventoryFile,imageFile,seatWindow};
