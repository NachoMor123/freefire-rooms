import {APP_CONFIG} from "./config.js";
import {demoRepository} from "./demo-repository.js";
import {apiRepository} from "./api-repository.js";
export const repository=APP_CONFIG.mode==="api"?apiRepository:demoRepository;