import Link from '../../../runtime/navigation';
import {HubPage,Card,KV} from '../ui/hub';
import {buttonVariants,Footnote,TechnicalDetails,textLinkClass} from '../ui/kit';
import {ExternalLink} from 'lucide-react';
import {adminNavigationGroups,adminDealerSteps,adminDealerTabs,adminCompanyTabs,adminAccountTabs,adminSystemTabs,materialHref} from '../../lib/admin-navigation';

// Hjälp (/admin/guide): the menu, who may change what, the words, the dealer flow and where the data comes from.
const GUIDE='https://github.com/Jakeminator123/scoutgaming/blob/main/apps/studio/docs/README.md';
const GLOSSARY='https://github.com/Jakeminator123/scoutgaming/blob/main/docs/TERMINOLOGI.md';
// Per page/tab: the read that fills it, and where that read ends up. Update this map with the current page consumers; completed inventories live in Git.
const sources:[string,string,string][]=[
  ['Översikt','GET /admin/_data/catalog + /studio/api/videos','doc.project, doc.administration, operators, operator_packages, media_records'],
  ['Dealers','GET /admin/_data/catalog + /studio/api/videos','doc.project dealers[], lines[]; media_records'],
  ['Dealers, fliken Klipp','GET /admin/_data/catalog + /studio/api/videos; PUT /studio/api/project; POST /studio/api/videos/upload','doc.project lines[], idlePolicy; media_records; Blob dealers/<id>/'],
  ['Dealers, fliken Klipp, Lobbymedia på grundloopens kort','POST /api/studio-lobby-media (spelmotorns ffmpeg härleder ur grundloopen); POST /studio/api/dealers/lobby-media','doc.project layerAssets[] roll portrait, dealers[].lobby; Blob croupier/media/portraits/; lobbyn läser via /api/presentation/layers/'],
  ['Dealers, fliken Röst och persona','samma läsning; POST /studio/api/dealers/voice (Röstprofil); POST /studio/api/dealers/persona; GET /studio/api/replies; POST /api/chat; A:moving-drift','doc.project dealers[].speechProfile, personaProfile; media_records; speech_reply_records; moving_drift_control'],
  ['Dealers, fliken Miljö','GET/POST /api/forge/<id>/studio (versioner och material, V3-manifest); POST /api/forge/<id>/studio/<version>/delete-check och /delete (Ta bort på Scener › Arkiv); PUT /studio/api/dealers/<id>/filmed-profile (landningar)','forge_dealers.profile.studioVersions[], studioMaterials[]; dealers[].filmedProfile; Blob dealers/<id>/'],
  ['Dealers, fliken Används av','GET /admin/_data/catalog + /studio/api/project + /studio/api/videos; A:resource-lifecycle','doc.project, doc.administration, operators, operator_packages'],
  ['Dealers, Ta bort (dealerlistan och dealerns meny)','POST /studio/api/dealers/{delete-check,delete}; Ta bort klipp: POST /studio/api/videos/{delete-check,delete}','doc.project dealers[], dealerSets[]; media_records (pending tills ingen referens finns); Blob'],
  ['Miljöer','GET /api/forge/<id>/studio per dealer (uppmätta miljöer); GET /admin/_data/catalog + /studio/api/project + /studio/api/videos; PUT /studio/api/project (äldre miljöer)','forge_dealers.profile.studioVersions[]; doc.project lanes[], layerAssets[]'],
  ['Miljöer, Exportera lobbybild','POST /studio/api/layer-assets/scene-export (sharp på servern)','doc.project layerAssets[] roll illustration, lanes[].illustration; Blob croupier/media/illustrations/'],
  ['Material','POST /api/forge/<id>/studio/materials (uppmätt, med vald dealer); POST /studio/api/layer-assets/upload (äldre); Ta bort: POST /studio/api/layer-assets/{delete-check,delete}; Ersätt: A:material-replace','forge_dealers.profile.studioMaterials[]; doc.project layerAssets[], layerAssetDeletions[]; Blob dealers/<id>/, backgrounds/, tables/'],
  ['Material, Skapa med AI','GET/POST /studio/api/layer-assets/generate (bara förslag); Använd laddar upp som ovan','sparar inget själv; det valda förslaget blir layerAssets[] med etiketten "AI · …"'],
  ['Material, filtret Stol, och Dealers, fliken Miljö: Skapa stol med AI','GET/POST /studio/api/layer-assets/generate (roll chair, bara förslag, med serverns V3-manifest); Använd: POST /api/forge/<id>/studio/materials','forge_dealers.profile.studioMaterials[] roll chair; Blob dealers/<id>/'],
  ['Miljöer, Bakgrundens händelser: Skapa bakgrundsloop','GET/POST /studio/api/layer-assets/motion-loop (start, sedan collect med biljetten); GET /studio/api/project','doc.project layerAssets[] (tyst bakgrundsvideo, etiketten "AI-loop …"); effektens clip i miljöutkastets bakgrundsupplevelse'],
  ['Bolag och spelbord','GET /admin/_data/catalog; A:resource-lifecycle; GET /studio/api/admin/workspace/company-team?operator=<id>','operators, operator_roles, operator_memberships, operator_packages; doc.administration rooms[]'],
  ['Ta bort miljö, bolag och spelbord (miljöns vy, bolagets Inställningar, spelbordets meny)','A:resource-delete-check, A:resource-delete (med kontrollens token)','doc.project lanes[]; doc.administration rooms[]; operator_packages (ny version utan spelbordet); journal, ledger och publiceringshistorik raderas aldrig'],
  ['Bolag, fliken Versioner','en Publicera: A:operator-package publish-company-assignment när både urval och tilldelning ändras; annars separat publicering; GET /studio/api/partner/journal?kind=publications','operator_packages (en atomisk revision), fryst presentation, branding.assignment; operator_audit_events'],
  ['Bolag, fliken Inställningar, Standard för nya spel','GET/POST /studio/api/admin/standard-appearance','doc.project standardAppearance; standardval ändrar inga befintliga spel'],
  ['Bolag, fliken Team','A:operator-create, A:operator-membership, A:operator-role','operators, operator_roles, operator_memberships, croupier_auth.users (inbjudan)'],
  ['Bolag, fliken Inställningar, Journal','GET /studio/api/partner/journal','operator_audit_events, operator_branding_drafts'],
  ['Spelbordet','GET /studio/api/partner/branding; A:room-game-config; A:room-state; A:operator-package publish-room','operator_branding_drafts, operator_packages; doc.administration roomGameConfigs, rooms[].state; shared_table_configs'],
  ['Konton, fliken Spelarkonton','A:players, A:transactions; players/create, status, password','croupier_game.players, player_accounts, transactions, player_admin_events'],
  ['Konton, fliken Scoutgamings personal','A:users; users/invite, resend, role, remove','croupier_auth.users, tokens'],
  ['System, fliken Drift','A:overview, A:shoes, A:shared-table-proof','doc.administration, players, transactions, blackjack_tables, shared_table_shoes, shared_table_audit'],
  ['System, fliken AI-agenter','GET/PATCH /studio/api/openclaw/admin','Director-tjänsten på Render (inte Neon); OPENAI_API_KEY-flaggan ur miljön'],
  ['System, fliken Integration','A:apikeys, A:emails; apikeys/create, revoke, rotate, launch, credit','croupier_auth.api_keys, varje nyckel för ett bolag (operator_id, spelmigrering 012); croupier_studio.operators för bolagsvalet'],
  ['System, fliken Beroenden','GET /admin/_data/catalog + /studio/api/project + /studio/api/videos; A:resource-lifecycle','doc.project, doc.administration, operators, operator_packages'],
];

export function AdminHelp() {
  return <HubPage title="Hjälp" intro="Vad varje menyval gör, vem som får ändra vad och orden vi använder." actions={<><a className={buttonVariants({variant:'secondary'})} href={GUIDE} target="_blank" rel="noopener">Användarguiden<ExternalLink aria-hidden="true"/></a><a className={buttonVariants({variant:'secondary'})} href={GLOSSARY} target="_blank" rel="noopener">Ordlistan<ExternalLink aria-hidden="true"/></a></>}>
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Menyn" aside={`${adminNavigationGroups.length} grupper`}>
        <KV items={adminNavigationGroups.flatMap(group=>group.links.map(link=>[link.label,<><Link href={link.href} className="font-semibold text-sg-text">{link.label}</Link> · {link.description}</>] as [string,React.ReactNode]))}/>
        <Footnote>Grupperna: {adminNavigationGroups.map(group=>group.label).join(' · ')}.</Footnote>
      </Card>
      <Card title="Vem får ändra vad">
        <KV items={[['Admin','skapar och tilldelar: dealers, klipp, tal, miljöer, material, bolag och spelbord'],['Bolaget','väljer inom tilldelningen på sina spelbord i Partnerportalen; publicerar med granskning'],['Spelaren','ser bara publicerade, öppna spelbord hos sitt bolag']]}/>
        <Footnote>Allt ett bolag kan ändra är en delmängd av det Admin kan ändra på samma objekt. En dold meny är ingen behörighet; servern avgör.</Footnote>
      </Card>
      <Card title="Orden">
        <KV items={[['Bolag','spelbolaget som får innehåll och har egna spelbord, eget team och egna versioner'],['Spelbord','bolagets ingång till ett spel; öppet eller pausat'],['Miljö','en versionerad uppsättning av dealerns underlag, bakgrund, bordsgrafik, stol och bordets geometri, uppmätt mot V3; säger också vad bolaget får välja'],['Dealer','filmad person med egna klipp, röst och persona'],['Material','biblioteket med alla filer: bakgrund, bordsgrafik, stol och lobbybild'],['Bordsgrafik','bilden av bordet'],['Lobbybild','miljöns bild i lobbyn och Admin, aldrig i spelet'],['Publicerad version','det spelarna får; varje publicering blir en ny version och ingen gammal ändras'],['Tilldelning','det bolaget får använda; publiceras som en version under Bolag › Versioner'],['Konto och spelare','Scoutgamings personal, bolagens team och spelarnas konton'],['Vila','dealerns grundloop mellan händelserna'],['Tagning','en inspelning av en replik'],['Insatsprofil','Casual, Privé eller High'],['Delat bord','flera spelare vid samma spelbord; enda spelvägen']]}/>
      </Card>
      <Card title="Skapa med AI">
        <p className="m-0 text-[13.5px]">Under <Link href={materialHref('bakgrund')} className={textLinkClass}>Material</Link> (Bakgrund och Bordsgrafik) tar AI fram förslag efter din beskrivning. Du väljer ett och klickar Använd. Bilden hamnar i materialbiblioteket. Inget bolag ser den förrän den ligger i en miljö som publiceras.</p>
        <Footnote>Bordsgrafik ritas efter en filmad dealers landningar och passar bara miljöer med samma landningar och placering; annars går den inte att välja eller publicera. En stol ritas efter dealerns filmade profil och sparas som dealerns uppmätta material (Material › Stol eller Dealer › Miljö). AI kräver <code>CROUPIER_AI_IMAGE_ENABLED=1</code> på servern; utan den står det "Inte påslaget". Skapa bakgrundsloop (effekten Egen rörelse · videoklipp i Bakgrundens händelser) visar modell och pris från servern och kräver <code>CROUPIER_AI_MOTION_ENABLED=1</code> och <code>CROUPIER_AI_MOTION_MODEL</code>.</Footnote>
      </Card>
      <Card title="Flödet för en ny dealer">
        <ol className="m-0 grid list-none gap-2 p-0">{adminDealerSteps.map((step,index)=><li key={step} className="flex items-center gap-2.5 text-[13.5px]"><span className="grid size-6 place-items-center rounded-full bg-sg-hover text-[11px] font-bold text-sg-muted">{index+1}</span>{step}</li>)}</ol>
        <Footnote>Stegen visas överst på dealerns sida med avklarade steg markerade; varje steg leder dit det görs. Flikarna: {adminDealerTabs.map(tab=>tab.label).join(' · ')}. Bolagets flikar: {adminCompanyTabs.map(tab=>tab.label).join(' · ')}. Konton: {adminAccountTabs.map(tab=>tab.label).join(' · ')}. System: {adminSystemTabs.map(tab=>tab.label).join(' · ')}.</Footnote>
      </Card>
    </div>
    <TechnicalDetails title="Tekniska detaljer · var uppgifterna kommer ifrån">
      <div className="overflow-x-auto"><table className="w-full border-collapse text-[12.5px] [&_td]:border-b [&_td]:border-sg-line-2 [&_td]:px-2 [&_td]:py-2 [&_td]:align-top [&_th]:border-b [&_th]:border-sg-border [&_th]:px-2 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold"><thead><tr><th>Sida och flik</th><th>Läsning / åtgärd</th><th>Lagring</th></tr></thead>
        <tbody>{sources.map(([page,read,storage])=><tr key={page}><td className="font-semibold text-sg-text">{page}</td><td className="font-mono text-[11.5px]">{read}</td><td>{storage}</td></tr>)}</tbody></table></div>
      <p className="m-0">A:x = /studio/api/admin/x. Spelare och transaktioner bär inget bolag i dag, så listorna visar alla bolag tillsammans. Varje API-nyckel hör till ett bolag.</p>
    </TechnicalDetails>
  </HubPage>;
}
