// A pointer to one published configuration, never a second media registry.
export function validateStandardAppearance(value) {
  const keys=['operatorId','roomId','packageRevision','configVersion','presentationLaneId'];
  const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length
    ||keys.some(key=>!Object.hasOwn(value,key))||!id(value.operatorId)||value.operatorId.length>100
    ||!id(value.roomId)||!id(value.presentationLaneId)||value.presentationLaneId.length>100
    ||!Number.isSafeInteger(value.packageRevision)||value.packageRevision<1
    ||typeof value.configVersion!=='string'||!/^room-config-[a-f0-9-]{36}$/.test(value.configVersion))
    throw Object.assign(new Error('studio_invalid_standard_appearance'),{code:'studio_invalid_standard_appearance',statusCode:422});
  return structuredClone(value);
}
