function effectiveSeats(record){
  const groups=Object.values(record.groups||{});
  const mapped=groups.reduce((n,g)=>n+g.total,0);
  const available=groups.reduce((n,g)=>n+g.available,0);
  const reserved=groups.reduce((n,g)=>n+g.reserved,0);
  const blocked=groups.reduce((n,g)=>n+g.blocked,0);
  const excluded=mapped-record.reportedTotal;
  const reconciled=record.status==='inconsistent'&&record.reportedAvailable===available&&
    Number.isSafeInteger(excluded)&&excluded>0&&excluded>=blocked&&excluded<=reserved+blocked;
  if(!reconciled)return {total:mapped,available,booked:reserved,blocked,grossCents:record.allSeatPricing?.estimatedGrossCents??null,reconciled:false};
  const booked=record.reportedTotal-available;
  const price=record.allSeatPricing;
  const grossCents=booked===reserved?price?.estimatedGrossCents??null:
    Number.isSafeInteger(price?.unitPriceCents)&&price?.estimatedGrossCents===reserved*price.unitPriceCents?
      booked*price.unitPriceCents:null;
  return {total:record.reportedTotal,available,booked,blocked:0,grossCents,reconciled:true,excludedPositions:excluded};
}
module.exports={effectiveSeats};
