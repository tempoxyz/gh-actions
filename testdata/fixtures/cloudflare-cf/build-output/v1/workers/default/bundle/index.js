import { Counter } from "./chunks/counter.js";
import greeting from "./data/greeting.md";
export { Counter };
export default { fetch: () => new Response(greeting) };
