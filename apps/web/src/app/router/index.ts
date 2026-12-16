import { createRouter, createWebHistory } from "vue-router";
import GamePage from "@/pages/game/ui/GamePage.vue";
import HomePage from "@/pages/home/ui/HomePage.vue";
import RoomsPage from "@/pages/rooms/ui/RoomsPage.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: HomePage },
    { path: "/rooms", name: "rooms", component: RoomsPage },
    { path: "/game/:id", name: "game", component: GamePage },
  ],
});
