import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "@/app/App.vue";
import { router } from "@/app/router";
import "@/app/styles/index.scss";
import { applyDesignTokens } from "@/shared/config";

applyDesignTokens();

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.mount("#app");
