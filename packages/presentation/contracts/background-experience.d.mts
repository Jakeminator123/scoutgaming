import type {BackgroundAnimationProfile} from './background-animation-profile.mjs';
import type {MediaStandardV3} from './media-standard-v3.mjs';
import type {LayerAsset} from './studio-model.mjs';
export type BackgroundExperience={schemaVersion:1;versionId:string;backgroundId:string;sourceManifest:MediaStandardV3;
  profile:BackgroundAnimationProfile;media:{sha256:string;assetId:string}[]};
export function backgroundExperienceAssetIds(value?:BackgroundExperience):string[];
export function validateBackgroundExperience(value:unknown,options?:{assets?:LayerAsset[];allowed?:string[]}):BackgroundExperience;
export const BACKGROUND_EXPERIENCE_DECIMALS:number;
export function compactBackgroundExperience<T>(value:T):T;
