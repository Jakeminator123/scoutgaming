export function mountPlayerReturn({entrySelection,document}) {
  const lobbyReturn = document.querySelector('.casino-return');
  if(lobbyReturn){
    // Use the validated document context, never a return URL or room from the query.
    const returnQuery=new URLSearchParams(entrySelection.operator?{operator:entrySelection.operator,...(entrySelection.roomId?{room:entrySelection.roomId}:{})}:{});
    lobbyReturn.href='/lobby'+(returnQuery.size?'?'+returnQuery:'');
  }
  return lobbyReturn;
}
