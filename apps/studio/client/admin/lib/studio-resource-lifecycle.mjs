// Operator lifecycle can change its package while leaving administration intact.
// Include both authorities; a stable read order is not itself a mutation.
export function lifecycleSnapshotKey(snapshot){
  const operators=snapshot.operators.map(row=>[row.id,row.packageRevision,row.status,row.archivedAt])
    .sort((left,right)=>left[0].localeCompare(right[0]));
  return JSON.stringify([snapshot.administrationRevision,operators]);
}

export const isActiveOperator=row=>row.status==='active'&&!row.archivedAt;
export function operatorLifecycleGroups(operators){
  return {active:operators.filter(isActiveOperator),trash:operators.filter(row=>Boolean(row.archivedAt)),
    suspended:operators.filter(row=>row.status==='suspended'&&!row.archivedAt)};
}

// Bolag och spelbord (Ta bort, Q7): no trash. Every company is listed under Bolag (one archived before Ta bort is
// marked arkiverat); rooms archived before it are listed apart, below the open and paused ones, with only Ta bort.
export function companyListGroups(operators,rooms){
  const live=rooms.filter(row=>row.state!=='archived'),archivedRooms=rooms.filter(row=>row.state==='archived');
  return {companies:operators,rooms:live,archivedRooms,counts:{bolag:operators.length,spelbord:live.length}};
}
