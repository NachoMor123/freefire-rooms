import {APP_CONFIG} from "./config.js?v=sa-mobile-ranking-install-20261230-v1";
import {demoRepository} from "./demo-repository.js?v=sa-mobile-ranking-install-20261230-v1";
import {apiRepository} from "./api-repository.js?v=sa-mobile-ranking-install-20261230-v1";
export const repository=APP_CONFIG.mode==="api"?apiRepository:demoRepository;