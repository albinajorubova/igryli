import { accountGamesSchema, accountLoginResponseSchema, accountProfileSchema, type AccountProfileUpdate } from "@sudoku/shared";
import { http } from "@/shared/api/http";

function auth(token: string) {
  return { headers: { Authorization: `Bearer ${token}` } };
}

export const accountApi = {
  async games(token: string) {
    const { data } = await http.get("/api/account/games", auth(token));
    return accountGamesSchema.parse(data);
  },
  async requestCode(email: string) {
    await http.post("/api/account/login-code", { email });
  },
  async login(email: string, code: string) {
    const { data } = await http.post("/api/account/login", { email, code });
    return accountLoginResponseSchema.parse(data);
  },
  async profile(token: string) {
    const { data } = await http.get("/api/account", auth(token));
    return accountProfileSchema.parse(data);
  },
  async updateProfile(token: string, profile: AccountProfileUpdate) {
    const { data } = await http.patch("/api/account", profile, auth(token));
    return accountProfileSchema.parse(data);
  },
  async logout(token: string) {
    await http.post("/api/account/logout", {}, auth(token));
  },
};
