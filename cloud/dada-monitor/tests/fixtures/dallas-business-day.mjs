// Synthetic Dec 23 source inventory, including the confirmed Dallas 2:00/2:50 AM slots.
export const dallasSource={theaterShowtimes:{theaters:[{
  id:'aacbt',name:'Cinemark Dallas',city:'Dallas',state:'TX',chainCode:'CNMK',
  isTicketing:true,theaterPageUrl:'/cinemark-dallas-aacbt/theater-page',
  variants:[{filmFormatHeader:'Standard',amenityGroups:[{movieID:'247784',showtimes:[
    ['dallas-evening','2026-12-23T17:00:00-06:00'],
    ['dallas-0200','2026-12-24T02:00:00-06:00'],
    ['dallas-0250','2026-12-24T02:50:00-06:00'],
    ['dallas-0359','2026-12-24T03:59:00-06:00'],
    ['dallas-035959','2026-12-24T03:59:59-06:00'],
    ['dallas-0400','2026-12-24T04:00:00-06:00'],
    ['dallas-previous-day','2026-12-22T23:59:59-06:00'],
    ['dallas-next-day','2026-12-25T02:50:00-06:00']
  ].map(([id,dateLocal])=>({
    id,type:'available',dateLocal,showtimeHashCode:`hash-${id}`,
    ticketingJumpPageURL:`https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?${new URLSearchParams({
      mid:'247784',tid:'aacbt',sdate:`${dateLocal.slice(0,10)}+${dateLocal.slice(11,19)}`,showtimehashcode:`hash-${id}`
    })}`
  }))}]}]
},{
  id:'galaxy-dallas',name:'Galaxy Dallas',city:'Dallas',state:'TX',chainCode:'GLXY',
  isTicketing:true,theaterPageUrl:'/galaxy-dallas/theater-page',
  variants:[{amenityGroups:[{movieID:'247784',showtimes:[{
    id:'galaxy-evening',type:'available',dateLocal:'2026-12-23T20:00:00-06:00',
    ticketingJumpPageURL:'https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=galaxy-dallas&sdate=2026-12-23%2B20%3A00'
  }]}]}]
}]}};
