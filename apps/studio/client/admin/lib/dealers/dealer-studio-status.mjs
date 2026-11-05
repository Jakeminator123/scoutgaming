// Status of a saved environment version (miljöversion; in code a Dealer Studio version) on the dealer's
// Miljö tab. The page reads the versions and their V3 check reports only. Neither carries an approval or a
// binding to a spelbord (docs/TERMINOLOGI.md, Miljö: "En version är en kandidat"), so every version is a
// candidate here. "Godkänd" and "används i spelbord" are shown first when a server field says so.
export const studioVersionStatus=Object.freeze({id:'candidate',label:'Kandidat',detail:'Den är inte godkänd och används inte i något spelbord.'});

// The same words as the version cards under Miljöer: a part, and a whole version, is Uppmätt, Avvikelse or Ej verifierad.
export const studioCheckLabels=Object.freeze({passed:Object.freeze({label:'Uppmätt',tone:'ok'}),failed:Object.freeze({label:'Avvikelse',tone:'danger'}),
  unverified:Object.freeze({label:'Ej verifierad',tone:'warn'})});
const rank={passed:0,unverified:1,failed:2};

/** The whole version is as measured as its worst part (reports from `studioVersionCompatibility`); no parts is not verified. */
export function studioCheckSummary(reports) {
  const statuses=Object.values(reports??{}).map(row=>Object.hasOwn(rank,row?.status??'')?row.status:'unverified');
  const status=statuses.length?statuses.reduce((worst,next)=>rank[next]>rank[worst]?next:worst,'passed'):'unverified';
  return {status,...studioCheckLabels[status]};
}
