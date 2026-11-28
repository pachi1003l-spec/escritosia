import {Eye, EyeOff, Lock, Moon, ShieldCheck, Sun, WifiOff} from 'lucide-react';
import React, {useState} from 'react';
import type {AuthUser} from '../types/escritosia';

interface AuthGateProps {
  isOnline: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (session: {token: string; user: AuthUser}) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  isOnline,
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [authorName, setAuthorName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isOnline) {
      setErrorMsg('Necesitas conexión a internet para registrar tu cuenta o iniciar sesión por primera vez.');
      return;
    }

    if (mode === 'register') {
      if (authorName.trim().length < 2) {
        setErrorMsg('Ingresa tu nombre o seudónimo literario (mínimo 2 caracteres).');
        return;
      }
      if (password.length < 8) {
        setErrorMsg('La contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Las contraseñas no coinciden.');
        return;
      }
      if (!privacyAccepted) {
        setErrorMsg('Debes aceptar la protección de privacidad de tu espacio literario.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        mode === 'register'
          ? {
              authorName: authorName.trim(),
              email: email.trim(),
              password,
              privacyAccepted,
            }
          : {
              email: email.trim(),
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });

      const data = (await res.json()) as {
        error?: string;
        token?: string;
        user?: AuthUser;
      };

      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error ?? 'No se pudo completar la autenticación.');
      }

      onAuthenticated({token: data.token, user: data.user});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#111214] text-[#18181B] dark:text-[#F4F3EE] flex flex-col">
      <header className="h-16 border-b border-[#E5E1D8] dark:border-zinc-800 px-6 sm:px-10 flex items-center justify-between gap-4">
        <span className="font-editorial text-2xl font-bold tracking-tight whitespace-nowrap">
          ESCRITOSIA
        </span>
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D8D3C8] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#F1EFEA] dark:hover:bg-zinc-800 transition"
          aria-label="Cambiar modo oscuro o claro"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{darkMode ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl rounded-2xl border border-[#E5E1D8] dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm">
          {/* Editorial Left Visual Column */}
          <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-[540px] bg-zinc-900 flex flex-col justify-end p-6 sm:p-8 text-white">
            <img
              src="/src/assets/images/cover_lluvia_ventana_1795840620506.jpg"
              alt="Escritorio literario junto a la ventana bajo la lluvia"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-black/25" />
            <div className="relative z-10 space-y-3">
              <p className="text-xs tracking-wide text-zinc-300">
                Taller literario privado · Versión 3.0
              </p>
              <h1 className="font-editorial text-3xl sm:text-4xl font-semibold leading-tight text-balance">
                Un espacio para escribir despacio y conservar cada palabra.
              </h1>
              <p className="text-xs text-zinc-200 leading-relaxed">
                Tus manuscritos, carpetas e ilustraciones permanecen aislados bajo tu cuenta privada, tanto en el servidor como en el almacenamiento local de tu dispositivo.
              </p>
            </div>
          </div>

          {/* Auth Form Column */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {mode === 'register' ? 'Crea tu cuenta privada' : 'Accede a tu taller'}
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                  El registro es obligatorio para proteger la privacidad de tus obras.
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F1EFEA] dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-white dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Registrarse
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-white dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Iniciar sesión
                </button>
              </div>
            </div>

            {!isOnline && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Estás sin conexión. Conéctate brevemente para registrar tu cuenta o iniciar sesión; después podrás escribir y trabajar sin internet.
                </span>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Nombre o seudónimo literario
                  </label>
                  <input
                    type="text"
                    required
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Ej.: Clara Mendoza"
                    className="w-full rounded-lg border border-[#D8D3C8] dark:border-zinc-700 bg-[#FAF9F6] dark:bg-zinc-950 px-3.5 py-2.5 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="autor@ejemplo.com"
                  className="w-full rounded-lg border border-[#D8D3C8] dark:border-zinc-700 bg-[#FAF9F6] dark:bg-zinc-950 px-3.5 py-2.5 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Contraseña {mode === 'register' ? '(mínimo 8 caracteres)' : ''}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#D8D3C8] dark:border-zinc-700 bg-[#FAF9F6] dark:bg-zinc-950 px-3.5 py-2.5 pr-10 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-[#18181B] dark:hover:text-zinc-200"
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Confirmar contraseña
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-[#D8D3C8] dark:border-zinc-700 bg-[#FAF9F6] dark:bg-zinc-950 px-3.5 py-2.5 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={privacyAccepted}
                      onChange={(e) => setPrivacyAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-400 text-[#1E40AF] focus:ring-[#1E40AF]"
                    />
                    <span className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Confirmo la creación de mi espacio privado: ningún otro usuario podrá ver mis escritos, carpetas o imágenes generadas.
                    </span>
                  </label>
                </>
              )}

              {errorMsg && (
                <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 disabled:opacity-50 transition"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Verificando...'
                    : mode === 'register'
                      ? 'Crear cuenta privada y entrar'
                      : 'Iniciar sesión en mi taller'}
                </span>
              </button>
            </form>

            <div className="pt-3 border-t border-[#E5E1D8] dark:border-zinc-800 flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0" />
              <span>
                Contraseña cifrada en el servidor y almacenamiento local aislado por usuario.
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
