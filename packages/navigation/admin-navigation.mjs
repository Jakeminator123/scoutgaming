// Shared menu, tab lists and dealer steps for the Admin shell and Hjälp. Words follow docs/TERMINOLOGI.md.
// Five groups (Johns regel R4 in docs/design/README.md): Översikt, Innehåll, Bolag, Konton, Scoutgaming. The first
// group has no label in the menu; it is the start page. `tools/check-ui-rules.mjs` warns above five.
export const adminNavigationGroups = [
  {id:'overview',label:'Översikt',description:'Det som väntar på Scoutgaming.',links:[
    {label:'Översikt',href:'/admin',description:'Det som väntar på dig, med länk till platsen där det åtgärdas.'},
  ]},
  {id:'content',label:'Innehåll',description:'Dealers, miljöer och material.',links:[
    {label:'Dealers',href:'/admin/dealers',description:'Ett nav per dealer: klipp, röst och persona, miljö, används av och inställningar.'},
    {label:'Miljöer',href:'/admin/scenes',description:'Varje miljö placerar bakgrund, dealer och bordsgrafik för dator och mobil och säger vilka dealers och vilket material den tillåter.'},
    {label:'Material',href:'/admin/material',description:'Bakgrunder, bordsgrafik och stolar på ett ställe: ladda upp, skapa med AI, ersätt och ta bort.'},
  ]},
  {id:'companies',label:'Bolag',description:'Bolagen och deras spelbord.',links:[
    {label:'Bolag och spelbord',href:'/admin/companies',description:'Ett nav per bolag: spelbord, team, publicerade versioner och inställningar med journalen.'},
  ]},
  {id:'accounts',label:'Konton',description:'Spelare och Scoutgamings personal.',links:[
    {label:'Konton',href:'/admin/accounts',description:'Spelarkonton för alla bolag (tills spelare knyts till bolag) och Scoutgamings egna konton.'},
  ]},
  {id:'scoutgaming',label:'Scoutgaming',description:'Drift och hjälp.',links:[
    {label:'System',href:'/admin/system',description:'Drift, AI-agenter, integration och beroenden. Den interna lobbyn öppnas från sidhuvudet.'},
    {label:'Hjälp',href:'/admin/guide',description:'Menyn, vem som får ändra vad, orden, dealerflödet och var uppgifterna kommer ifrån.'},
  ]},
];
export const adminMenuLinks = adminNavigationGroups.flatMap(group=>group.links);
// The dealer nav: Klipp (the clip map), Röst och persona, Miljö (the V3 versions with background, bordsgrafik,
// stol and the dealer's landings), Används av and Inställningar. Retired tab ids land on the nearest tab.
export const adminDealerTabs = [
  {id:'klipp',label:'Klipp'},{id:'tal',label:'Röst och persona'},{id:'miljo',label:'Miljö'},
  {id:'anvands',label:'Används av'},{id:'installningar',label:'Inställningar'},
];
// Jakobs dealerflöde, each step with a real done state read from the register (dealer-hub.tsx).
export const adminDealerSteps = ['Skapa dealer','Klipp','Röst och persona','Miljö','Spelbord','Publicera'];
// Material (/admin/material) filters by kind. Stol is measured material only (V3). Ta bort is one step (Jakobs beslut
// Q7): there is no Arkiverat filter, and an old filter=arkiverat address lands on the first filter.
// Miljöer (/admin/scenes) has no tabs: the list, or one environment's editor (`composition=<id>`).
export const adminMaterialFilters = [{id:'bakgrund',label:'Bakgrund'},{id:'bordsgrafik',label:'Bordsgrafik'},{id:'stol',label:'Stol'}];
export const adminMaterialFilterId = value => adminMaterialFilters.some(row=>row.id===value) ? value : adminMaterialFilters[0].id;
const query = params => {const text=new URLSearchParams(Object.entries(params).filter(([,value])=>typeof value==='string'&&value)).toString();return text?'?'+text:'';};
/** The environment list, or one environment's editor when `id` is given; `extra` keeps a dealer, room or game choice. */
export const environmentHref = (id, extra={}) => '/admin/scenes' + query({composition:id, ...extra});
/** Material with one filter (bakgrund, bordsgrafik, stol); `extra` keeps a game or room choice. */
export const materialHref = (filter, extra={}) => '/admin/material' + query({filter:adminMaterialFilterId(filter), ...extra});
// No Papperskorg tab (Q7): an old tab=papperskorg address lands on Bolag.
export const adminCompanyListTabs = [{id:'bolag',label:'Bolag'},{id:'spelbord',label:'Alla spelbord'}];
// Spelbord first (the default tab). Versioner holds the company's assignment and its published versions.
// Spelare och ekonomi and Integration return when step F gives data per company.
export const adminCompanyTabs = [
  {id:'spelbord',label:'Spelbord'},{id:'team',label:'Team'},{id:'versioner',label:'Versioner'},{id:'installningar',label:'Inställningar'},
];
// Retired tab ids land on the nearest tab, so old bookmarks keep working: the appearance tab moved into the
// spelbord, the assignment to Versioner, the journal to Inställningar; Studio and Landningar became Miljö.
export const adminTabAliases = {
  company:{utseende:'spelbord',tilldelning:'versioner',spelare:'spelbord',integration:'spelbord',journal:'installningar'},
  dealer:{studio:'miljo',landningar:'miljo'},
  system:{lobby:'drift'},
};
// Materialval is the glossary's word for the table's own background, bordsgrafik and dealer choices; the tab id
// `utseende` stays for bookmarks.
export const adminRoomTabs = [
  {id:'utseende',label:'Materialval'},{id:'dealer',label:'Dealer'},{id:'spel',label:'Spelinställningar'},
  {id:'tillganglighet',label:'Tillgänglighet'},{id:'bolagets-val',label:'Bolagets val'},{id:'historik',label:'Historik'},
];
// Konton: players (every company, for support, until step F) and Scoutgaming's own staff.
export const adminAccountTabs = [{id:'spelare',label:'Spelarkonton'},{id:'personal',label:'Scoutgamings personal'}];
// Four tabs. Intern lobby is a link in System's page header. Spelare and personal moved to Konton (the
// redirect in admin-workspace-routes.mjs carries old addresses there).
export const adminSystemTabs = [
  {id:'drift',label:'Drift'},{id:'agenter',label:'AI-agenter'},{id:'integration',label:'Integration'},{id:'beroenden',label:'Beroenden'},
];
const tabsFor = {dealer:adminDealerTabs,companies:adminCompanyListTabs,company:adminCompanyTabs,room:adminRoomTabs,accounts:adminAccountTabs,system:adminSystemTabs};
export const adminTabId = (page,value) => {
  const aliases=adminTabAliases[page]??{},id=typeof value==='string'&&Object.hasOwn(aliases,value)?aliases[value]:value;
  return (tabsFor[page]??[]).some(tab=>tab.id===id) ? id : (tabsFor[page]?.[0]?.id??'');
};
