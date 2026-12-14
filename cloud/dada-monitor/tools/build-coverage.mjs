import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

// Reproducible geographic expansion, not a claim that Fandango lists every cinema.
const root=new URL('../',import.meta.url);
const core=JSON.parse(readFileSync(new URL('dada-core-markets.json',root),'utf8'));
const overrides=JSON.parse(readFileSync(new URL('coverage-overrides.json',root),'utf8'));
const excluded=new Set(overrides.unsupportedSearchZips);
const aliases=overrides.searchZipAliases??{};
const states=new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
const text=execFileSync('unzip',['-p',process.argv[2],'US.txt'],{encoding:'utf8',maxBuffer:20e6});
const points=[...new Map(text.trim().split('\n').map(l=>l.split('\t')).filter(r=>states.has(r[4])&&/^\d{5}$/.test(r[1])&&Number.isFinite(+r[9])&&Number.isFinite(+r[10])).map(r=>[r[1],{zip:r[1],city:r[2],state:r[4],lat:+r[9],lng:+r[10]}])).values()].sort((a,b)=>a.zip.localeCompare(b.zip));
const byZip=new Map(points.map(p=>[p.zip,p]));
const radius=40,rad=Math.PI/180;
function miles(a,b){const x=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lng-b.lng)*rad/2)**2;return 3958.76*2*Math.asin(Math.min(1,Math.sqrt(x)));}
const centers=core.map(m=>byZip.get(m[1]));
if(centers.some(p=>!p))throw new Error('Core ZIP missing from geographic source');
const markets=[...core];
for(const point of points)if(!centers.some(c=>Math.abs(c.lat-point.lat)<radius/69+.01&&miles(c,point)<=radius)){
  const chosen=excluded.has(point.zip)&&!aliases[point.zip]?points.filter(p=>!excluded.has(p.zip)||aliases[p.zip]).sort((a,b)=>miles(a,point)-miles(b,point)||a.zip.localeCompare(b.zip))[0]:point;
  if(miles(chosen,point)>radius)throw new Error(`No replacement center near ${point.zip}`);
  centers.push(chosen);
  const city=chosen.city.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7E]/g,'');
  markets.push([`${city}, ${chosen.state}`,aliases[chosen.zip]??chosen.zip]);
  if(chosen!==point)console.log(`Replaced search center ${point.zip} with ${chosen.zip} (${city})`);
}
let maxDistance=0;
for(const point of points){const nearby=centers.filter(c=>Math.abs(c.lat-point.lat)<radius/69+.01);const nearest=Math.min(...nearby.map(c=>miles(c,point)));if(nearest>radius)throw new Error('Uncovered postal centroid');maxDistance=Math.max(maxDistance,nearest);}
const metadata={version:1,method:'geographic-zip-sweep',marketCount:markets.length,coreMarkets:core.length,stateCount:states.size,postalCentroids:points.length,centroidSpacingMiles:radius,maxCentroidDistanceMiles:+maxDistance.toFixed(3),excludedSearchZips:[...excluded],searchZipAliases:aliases,exhaustive:false,
  source:'https://download.geonames.org/export/zip/US.zip',sourceSha256:createHash('sha256').update(text).digest('hex'),license:'CC BY 4.0',attribution:'GeoNames',attributionUrl:'https://www.geonames.org/',
  limitation:'ZIP centroids are geographic estimates, not a theatre census. Fandango applies its own nearby-search limits and may omit venues or listings. Completing every configured search does not prove exhaustive US coverage.'};
writeFileSync(new URL('dada-markets.json',root),JSON.stringify(markets,null,2)+'\n');
writeFileSync(new URL('coverage-plan.json',root),JSON.stringify(metadata,null,2)+'\n');
console.log(JSON.stringify(metadata));
