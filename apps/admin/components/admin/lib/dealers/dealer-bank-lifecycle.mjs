const usesDealer = (lane, id) => lane.dealers?.includes(id) || lane.layers?.dealer?.default === id || lane.layers?.dealer?.allowed?.includes(id);

// Relationship fields establish ownership. A filename, label or version-like ID
// never creates a dealer or makes another dealer's media part of this bank.
export function lifecycleBank(project, inventory, catalog, dealerId) {
  const active = project.dealers.find(row => row.id === dealerId);
  const trash = project.dealerTrash?.find(row => row.dealer.id === dealerId);
  const registered = catalog?.source === 'registered' && catalog.administration.dealers.some(row => row.id === dealerId);
  if (!registered || !active && !trash) return null;
  return {
    dealer: active ?? trash.dealer, archived: !active, deletionPending: Boolean(trash?.deletion),
    videos: inventory.videos.filter(row => (row.classification?.dealerId ?? row.dealer) === dealerId && row.deletion?.state !== 'deleted'),
    compositions: [...(project.lanes ?? []).filter(row => usesDealer(row, dealerId)), ...(trash?.compositions ?? [])],
    rooms: catalog.administration.rooms.filter(row => row.dealerIds.includes(dealerId)),
  };
}

// These are exact references in the supplied draft, not a claim of complete
// published/other-workspace coverage. The existing server owns those checks.
export function lifecycleClipReferences(project, videoId, { includeArchive = false } = {}) {
  const result = [];
  const add = (kind, label) => { if (!result.some(row => row.kind === kind && row.label === label)) result.push({ kind, label }); };
  const lines = (rows, kind = 'line') => { for (const line of rows ?? []) for (const variant of line.variants ?? []) if (variant.videoGenerationId === videoId) add(kind, `${line.label} · ${variant.label} (${line.dealerId})`); };
  const idle = (policy, label, kind = 'idle') => { if ([...(policy?.base ?? []), ...(policy?.variants ?? [])].some(row => row.videoId === videoId)) add(kind, label); };
  const families = (rows, kind = 'family') => { for (const family of rows ?? []) if (family.variants.some(row => row.videoId === videoId)) add(kind, family.familyId); };
  lines(project.lines); idle(project.idlePolicy, 'Gemensam grundloop');
  for (const dealer of project.dealers) if (dealer.speechProfile?.reference?.videoId === videoId) add('speech', `Talreferens · ${dealer.label}`);
  for (const row of project.dealerIdlePolicies ?? []) idle(row.policy, `Grundloop · ${row.dealerId}`);
  families(project.mediaPolicy);
  for (const set of project.dealerSets ?? []) if (set.clipIds.includes(videoId)) add('set', `${set.name}${set.archived ? ' (arkiverad kategori)' : ''}`);
  for (const row of project.legacyClipPolicy ?? []) if (row.clipId === videoId) add('line', `${row.dealerId} · ${row.part}`);
  for (const lane of project.lanes ?? []) if (lane.idle?.variants?.includes(videoId)) add('composition', lane.label);
  if (includeArchive) for (const entry of project.dealerTrash ?? []) {
    if (entry.dealer.speechProfile?.reference?.videoId === videoId) add('archive', `Arkiverad talreferens · ${entry.dealer.label}`);
    lines(entry.lines, 'archive'); idle(entry.idlePolicy, `Arkiverad grundloop · ${entry.dealer.label}`, 'archive');
    idle(entry.globalIdlePolicy, `Arkiverad gemensam grundloop · ${entry.dealer.label}`, 'archive'); families(entry.mediaPolicy, 'archive');
    for (const row of entry.legacyClipPolicy ?? []) if (row.clipId === videoId) add('archive', `${row.dealerId} · ${row.part}`);
    for (const lane of entry.compositions ?? []) if (lane.idle?.variants?.includes(videoId)) add('archive', lane.label);
  }
  return result;
}

export function lifecycleMessage(cause) {
  const code = typeof cause === 'string' ? cause : cause?.code ?? cause?.message;
  return ({
    studio_media_ownership_unknown: 'Filens exakta ägare saknas. Den kan inte ändras här.',
    studio_media_snapshot_incomplete: 'Filens hash eller sparade version saknas. Läs om registret.',
    studio_retained_media_immutable: 'Originalets identitet och klassificering kan inte ändras här.',
    studio_dealer_not_registered: 'Dealern finns inte i registret. Läs om listan.',
    studio_dealer_archived: 'Dealern är arkiverad och kan bara tas bort, under Dealers.',
    studio_dealer_inactive: 'Den historiska dealeridentiteten kan inte återställas som aktiv.',
    studio_media_in_use: 'En sparad koppling, annan arbetsyta eller publicering behöver mediafilen. Den bevaras.',
    studio_media_published: 'En publicerad version behöver klippet. Det bevaras.',
    studio_dealer_published: 'En publicerad version behöver dealern eller klippen. De bevaras.',
    studio_dealer_in_use: 'En kategori, miljö eller ett spelbord behöver dealern. Koppla loss berörda referenser och spara först.',
    studio_dealer_set_invalid: 'Välj ett unikt kategorinamn/id under en registrerad dealer och exakta klipp.',
    studio_dealer_set_missing: 'Kategorin finns inte längre. Läs om innan du fortsätter.',
    studio_media_owned_elsewhere: 'Samma media används av en annan arbetsyta och bevaras.',
    studio_media_upload_grant_active: 'En uppladdningstillåtelse är fortfarande giltig. Kontrollera igen när den har löpt ut.',
    studio_dealer_restore_conflict: 'Arkivets klipp eller miljöer har ändrats. Återställningen stoppades.',
    studio_media_deletion_pending: 'Borttagningen har redan påbörjats. Läs om registret.',
    studio_dealer_delete_pending: 'Borttagningen av dealern har påbörjats. Läs om innan du slutför den.',
    studio_media_delete_failed: 'Raderingen kunde inte bekräftas. Filen kan redan vara raderad; läs om innan du fortsätter.',
    studio_media_delete_coverage_incomplete: 'Servern kan inte verifiera alla lagringsberoenden. Borttagningen är spärrad.',
    studio_delete_coverage_incomplete: 'Servern kan inte verifiera alla lagringsberoenden. Borttagningen är spärrad.',
    studio_dealer_archive_coverage_incomplete: 'Servern kunde inte kontrollera alla spelbord och publiceringar. Borttagningen är spärrad.',
    studio_dealer_replacement_required: 'Välj en kompatibel ersättare för de berörda spelborden.',
    studio_dealer_replacement_profile_missing: 'Ersättaren saknar en registrerad filmprofil.',
    studio_dealer_replacement_incompatible: 'Ersättarens klipp täcker inte de berörda spelbordens behov.',
    studio_dealer_replacement_calibration_missing: 'Ersättaren saknar kalibrering för de berörda spelborden.',
    studio_dealer_replacement_material_incompatible: 'Ersättaren passar inte spelbordens material.',
    studio_dealer_replacement_frozen_conflict: 'Ersättaren kan inte användas med spelbordets låsta inställningar.',
    studio_dealer_replacement_room_incompatible: 'Ersättaren passar inte de berörda spelborden.',
    studio_dealer_retirement_active_window: 'Dealern behövs fortfarande av ett pågående spel eller en återleverans. Kontrollera igen när det är avslutat.',
    studio_dealer_retirement_restore_confirmation: 'Bekräfta att de angivna spelbordens sparade återställning får släppas.',
    studio_dealer_retirement_scope_conflict: 'En delad koppling kunde inte ändras säkert. Borttagningen stoppades.',
    studio_dealer_retirement_config_missing: 'Ett berört spelbord saknar den konfiguration som behövs för bytet.',
    studio_dealer_retirement_standard_in_use: 'Dealern används som standard. Byt standard innan du tar bort den.',
    studio_conflict: 'Registret eller urvalet har ändrats. Läs om och granska åtgärden igen.',
    studio_lifecycle_response_invalid: 'Resultatet kunde inte bekräftas. Läs om innan du fortsätter.',
    studio_request_rejected: 'N1-behörigheten saknas eller har gått ut. Logga in igen.',
    studio_presentation_runtime_update_required: 'Spelmotorn måste uppdateras innan ändringen kan göras.',
  })[code] ?? 'Åtgärden kunde inte bekräftas. Läs om registret innan du fortsätter.';
}
