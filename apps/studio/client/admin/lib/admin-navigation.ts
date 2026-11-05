export type AdminNavigationLink = {label:string;href:string;description:string};
export type AdminTab = {id:string;label:string};
export {adminNavigationGroups,adminMenuLinks,adminDealerTabs,adminDealerSteps,environmentHref,adminCompanyTabs,adminRoomTabs,adminAccountTabs,adminSystemTabs} from '../../../../../packages/navigation/admin-navigation.mjs';
import * as navigation from '../../../../../packages/navigation/admin-navigation.mjs';
import {adminMenuLinks} from '../../../../../packages/navigation/admin-navigation.mjs';
// Ta bort (Jakobs beslut Q7) has no trash: Admin shows no Arkiverat filter under Material. An old address with
// filter=arkiverat lands on the first filter. The navigation package still lists both until it is cleaned there.
export const adminMaterialFilters:AdminTab[] = navigation.adminMaterialFilters.filter(row=>row.id!=='arkiverat');
export const adminMaterialFilterId = (value:string|null|undefined):string => adminMaterialFilters.some(row=>row.id===value) ? value as string : adminMaterialFilters[0].id;
export const materialHref = (filter:string, extra:Record<string,string|undefined>={}):string => navigation.materialHref(adminMaterialFilterId(filter), extra);
// Bolag och spelbord has no Papperskorg tab either; an old tab=papperskorg address lands on Bolag.
export const adminCompanyListTabs:AdminTab[] = navigation.adminCompanyListTabs.filter(row=>row.id!=='papperskorg');
export const adminTabId = (page:string,value:string|null|undefined):string => {
  const id=navigation.adminTabId(page,value);
  return page==='companies'&&!adminCompanyListTabs.some(row=>row.id===id)?adminCompanyListTabs[0].id:id;
};
export const adminPageLabels:Record<string,string> = Object.fromEntries(adminMenuLinks.map(link=>[link.href,link.label]));
