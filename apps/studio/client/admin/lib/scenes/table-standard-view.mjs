// Standardbord in Placera (Miljöer › Lager och placering): the quiet row's words. The server reads the
// film bank's standard and its measured placement (GET /api/forge/<dealer>/studio/table-standard/<environment>[/<table graphic>]); the
// editor plans the change on its own draft (table-standard.mjs). Pure, so the row and its test agree.
export const TABLE_STANDARD_RESET='Återställ till standarden';

/** The read for one dealer, environment and the table graphic in view (path segments, no query string). */
export function tableStandardPath(dealerId,{compositionId,tableId}={}) {
  const parts=[dealerId,'studio','table-standard',...(compositionId?[compositionId,...(tableId?[tableId]:[])]:[])];
  return '/api/forge/'+parts.map(encodeURIComponent).join('/');
}

/**
 * The row for a standard (null without one): text, the table's name, whether Återställ till standarden
 * would change the draft (reset: the editor's own plan, mode 'reset'), and a note when the placement's
 * contact row (dealerSplit) waits for the engine. inUse: the environment already has the standard.
 */
export function tableStandardView(standard,{reset=null,inUse=false,dealerSplit=null}={}) {
  if(!standard)return null;
  const table=standard.table.label;
  if(standard.status==='table-missing')return {tone:'warn',text:'Standardbordet är inte uppladdat än.',detail:table,action:false,note:null};
  if(standard.status==='placement-missing')return {tone:'warn',text:'Standardbordet saknar uppmätt placering för den här filmbanken.',detail:table,action:false,note:null};
  const placement=standard.placement,how=placement.method==='uppmätt'?'uppmätt':'förslag';
  const other=reset?.reason==='other-table';
  return {tone:inUse?'ok':'neutral',text:`Standard från filmbanken ${standard.filmBankLabel} (${how} ${placement.measuredAt})`,
    detail:(standard.table.alternative?'Alternativ till Standardbordet: ':'Standardbord: ')+table
      +(inUse?' · miljön använder standarden':other?' · välj den som bordsgrafik för att använda standarden':''),
    action:!inUse&&reset?.reason===null&&reset.changed===true,
    note:dealerSplit&&!inUse?'Kontaktraden sparas först när spelmotorn läser v48.':null};
}
