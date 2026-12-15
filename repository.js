import { APP_CONFIG } from "./config.js";
import { demoRepository } from "./demo-repository.js";
import { apiRepository } from "./api-repository.js";
// Las pantallas dependen de este contrato, no del almacenamiento elegido.
export const repository = APP_CONFIG.mode === "api" ? apiRepository : demoRepository;