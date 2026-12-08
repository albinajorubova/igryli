import { ref, shallowRef } from "vue";
import { isAxiosError } from "axios";
import { accountProfileUpdateSchema, accountSessionTokenSchema, requestLoginCodeSchema, verifyLoginCodeSchema } from "@sudoku/shared";
import { accountApi } from "@/entities/account/api/account";
import { currentApiOrigin } from "@/shared/api/http";

const sessionKey = `sudoku:account:${currentApiOrigin}`;
type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Profile = Awaited<ReturnType<typeof accountApi.profile>>;

function browserStorage(): SessionStorage | undefined {
  try { return window.sessionStorage; } catch { return undefined; }
}

export function useAccount(storage = browserStorage()) {
  const account = shallowRef<Profile | null>(null);
  const email = ref("");
  const sentTo = ref("");
  const code = ref("");
  const username = ref("");
  const displayName = ref("");
  const busy = ref(false);
  const error = ref("");
  const status = ref("");
  const token = ref("");
  try { token.value = accountSessionTokenSchema.safeParse(storage?.getItem(sessionKey)).data ?? ""; }
  catch { /* The browser may block storage. */ }

  function setToken(value: string) {
    token.value = value;
    try {
      if (value) storage?.setItem(sessionKey, value);
      else storage?.removeItem(sessionKey);
    } catch { /* The current tab can still use an in-memory session. */ }
  }

  function showProfile(profile: Profile) {
    account.value = profile;
    username.value = profile.username ?? "";
    displayName.value = profile.displayName ?? "";
  }

  function changeEmail() {
    sentTo.value = "";
    code.value = "";
    error.value = "";
    status.value = "";
  }

  async function run<T>(action: () => Promise<T>) {
    if (busy.value) return;
    busy.value = true;
    error.value = "";
    status.value = "";
    try {
      return await action();
    } catch (cause) {
      const kind = isAxiosError<{ error?: string }>(cause) ? cause.response?.data?.error : undefined;
      switch (kind) {
        case "account_session_required":
          setToken("");
          account.value = null;
          error.value = "Сессия истекла. Войдите снова.";
          break;
        case "invalid_login_code":
          error.value = "Код неверный или устарел. Проверьте код или запросите новый.";
          break;
        case "login_code_cooldown":
          error.value = "Подождите минуту между запросами кода.";
          break;
        case "email_login_unavailable":
          error.value = "Отправка писем на этом сервере сейчас недоступна.";
          break;
        case "local_login_requires_test_email":
          error.value = "Для локального входа используйте адрес на .test, например player@example.test.";
          break;
        case "username_taken":
          error.value = "Это имя для приглашений уже занято.";
          break;
        default:
          error.value = "Не удалось выполнить запрос. Попробуйте ещё раз.";
      }
    } finally {
      busy.value = false;
    }
  }

  function requestCode() {
    return run(async () => {
      const parsed = requestLoginCodeSchema.safeParse({ email: sentTo.value || email.value });
      if (!parsed.success) {
        error.value = "Введите действительный email.";
        return;
      }
      await accountApi.requestCode(parsed.data.email);
      sentTo.value = parsed.data.email;
      code.value = "";
    });
  }

  function login() {
    return run(async () => {
      const parsed = verifyLoginCodeSchema.safeParse({ email: sentTo.value, code: code.value });
      if (!parsed.success) {
        error.value = "Введите восемь цифр из письма.";
        return;
      }
      const session = await accountApi.login(parsed.data.email, parsed.data.code);
      setToken(session.token);
      showProfile(session.account);
      changeEmail();
    });
  }

  function restore() {
    return run(async () => { if (token.value) showProfile(await accountApi.profile(token.value)); });
  }

  function save() {
    return run(async () => {
      const parsed = accountProfileUpdateSchema.safeParse({ username: username.value, displayName: displayName.value });
      if (!parsed.success) {
        error.value = "Проверьте имена. Имя для приглашений состоит из 3–24 латинских букв, цифр или знаков подчёркивания.";
        return;
      }
      showProfile(await accountApi.updateProfile(token.value, parsed.data));
      return true;
    });
  }

  function logout() {
    return run(async () => {
      await accountApi.logout(token.value);
      email.value = account.value?.email ?? "";
      setToken("");
      account.value = null;
      changeEmail();
      status.value = "Вы вышли из аккаунта.";
    });
  }

  return { account, token, email, sentTo, code, username, displayName, busy, error, status, changeEmail, requestCode, login, restore, save, logout };
}
