import {Compass, Eye, EyeOff, Lock, Moon, Scale, ShieldCheck, Sun, WifiOff} from 'lucide-react';
import React, {useState} from 'react';
import {
  authenticateWithGoogle,
  confirmPasswordReset,
  isGoogleClientConfigured,
  loginWithEmailPassword,
  obtainGoogleCredentialFromGIS,
  registerWithEmailPassword,
  requestPasswordReset,
  signInWithSupabaseGoogleOAuth,
} from '../services/authService';
import {isSupabaseConfigured} from '../services/supabaseClient';
import type {AgeBracket, AuthUser, LegalDocumentId} from '../types/escritosia';
import {AppIcon, AppLogotype} from './BrandAssets';
import {LegalCenterView} from './LegalCenterView';
import {PWAInstallButton} from './PWAInstallButton';

const GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';

interface AuthGateProps {
  isOnline: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (session: {token: string; user: AuthUser}) => void;
  onOpenExplore?: () => void;
}

const GoogleLogoIcon: React.FC<{className?: string}> = ({className = 'w-4 h-4'}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const AuthGate: React.FC<AuthGateProps> = ({
  isOnline,
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
  onOpenExplore,
}) => {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [authorName, setAuthorName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ageBracket, setAgeBracket] = useState<AgeBracket>('adult');
  // Section 16: Never pre-check consent checkboxes
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [legalModalDoc, setLegalModalDoc] = useState<{
    section: 'legal' | 'help';
    docId: LegalDocumentId;
  } | null>(null);

  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<'email' | 'code' | 'new-password' | 'success'>('email');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [inputCode, setInputCode] = useState('');
  const [recoveryNewPass, setRecoveryNewPass] = useState('');
  const [recoveryConfirmPass, setRecoveryConfirmPass] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);
  const [recoveryPreviewCode, setRecoveryPreviewCode] = useState<string | null>(null);
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);

  const [showGooglePreviewModal, setShowGooglePreviewModal] = useState(false);
  const [googlePreviewEmail, setGooglePreviewEmail] = useState('');
  const [googlePreviewName, setGooglePreviewName] = useState('');
  const [googlePreviewError, setGooglePreviewError] = useState<string | null>(null);

  const persistAndCompleteSession = (session: {token: string; user: AuthUser}) => {
    try {
      window.localStorage.setItem('escritosia_sesion', JSON.stringify(session));
      window.localStorage.setItem('escritosia_session', JSON.stringify(session));
    } catch {
      // Ignore storage errors
    }
    onAuthenticated(session);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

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
      if (!termsAccepted || !privacyAccepted) {
        setErrorMsg(
          'Debes aceptar expresamente los Términos y condiciones y la Política de privacidad.'
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const session =
        mode === 'register'
          ? await registerWithEmailPassword({
              authorName: authorName.trim(),
              email: email.trim(),
              password,
              ageBracket,
              privacyAccepted,
              termsAccepted,
              acceptedPolicyIds: [
                'terms',
                'privacy',
                'coexistence',
                'content',
                'intellectual_property',
                'moderation',
              ],
            })
          : await loginWithEmailPassword({
              email: email.trim(),
              password,
            });

      persistAndCompleteSession(session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleButtonClick = async () => {
    setErrorMsg(null);
    if (mode === 'register' && (!termsAccepted || !privacyAccepted)) {
      setErrorMsg(
        'Debes aceptar expresamente los Términos y condiciones y la Política de privacidad antes de registrarte con Google.'
      );
      return;
    }

    if (!GOOGLE_CLIENT_ID && !isGoogleClientConfigured()) {
      if (isSupabaseConfigured()) {
        setGoogleLoading(true);
        try {
          await signInWithSupabaseGoogleOAuth();
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'No se pudo iniciar sesión con Google en Supabase.'
          );
          setGoogleLoading(false);
        }
        return;
      }
      setGooglePreviewEmail(email.trim());
      setGooglePreviewName(authorName.trim());
      setGooglePreviewError(null);
      setShowGooglePreviewModal(true);
      return;
    }

    setGoogleLoading(true);
    try {
      const credential = await obtainGoogleCredentialFromGIS(GOOGLE_CLIENT_ID);
      const session = await authenticateWithGoogle({
        credential,
        ageBracket: mode === 'register' ? ageBracket : 'adult',
      });
      persistAndCompleteSession(session);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGooglePreviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGooglePreviewError(null);
    const cleanedEmail = googlePreviewEmail.trim().toLowerCase();
    if (!cleanedEmail || !cleanedEmail.includes('@')) {
      setGooglePreviewError('Ingresa un correo electrónico válido de Google.');
      return;
    }

    setGoogleLoading(true);
    try {
      const session = await authenticateWithGoogle({
        credential: {
          email: cleanedEmail,
          authorName: googlePreviewName.trim() || cleanedEmail.split('@')[0] || 'Escritor/a',
          googleId: `google-local-${cleanedEmail}`,
        },
        ageBracket: mode === 'register' ? ageBracket : 'adult',
      });
      setShowGooglePreviewModal(false);
      persistAndCompleteSession(session);
    } catch (err) {
      setGooglePreviewError(
        err instanceof Error ? err.message : 'No se pudo continuar con Google.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2E9D8] dark:bg-[#111214] text-[#18181B] dark:text-[#F4F3EE] flex flex-col">
      <header className="h-16 border-b border-[#D6C8AF] dark:border-zinc-800 px-6 sm:px-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AppIcon className="w-8 h-8 rounded-lg shadow-sm" />
          <span className="font-editorial text-2xl font-bold tracking-tight whitespace-nowrap text-[#302A26] dark:text-zinc-100">
            ESCRITOSIA
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          {onOpenExplore && (
            <button
              type="button"
              onClick={onOpenExplore}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#1E40AF]/40 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-[#1E40AF] dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 transition"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Explorar / Lecturas Públicas</span>
            </button>
          )}
          <PWAInstallButton variant="header" />
          <button
            type="button"
            onClick={() => setLegalModalDoc({section: 'legal', docId: 'terms'})}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition"
          >
            <Scale className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Centro legal</span>
          </button>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition"
            aria-label="Cambiar modo oscuro o claro"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkMode ? 'Modo claro' : 'Modo oscuro'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl rounded-2xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm">
          {/* Editorial Left Visual Column */}
          <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-[580px] bg-zinc-900 flex flex-col justify-between p-6 sm:p-8 text-white">
            <img
              src="/src/assets/images/cover_lluvia_ventana_1795840620506.jpg"
              alt="Escritorio literario junto a la ventana bajo la lluvia"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/25" />
            
            <div className="relative z-10">
              <AppLogotype className="bg-[#FAF4E8]/95 backdrop-blur-sm text-[#302A26] shadow-xl border border-[#B49A78]/30 max-w-[280px]" />
            </div>

            <div className="relative z-10 space-y-3">
              <p className="text-xs tracking-wide text-zinc-300">
                Taller literario privado · Comunidad segura
              </p>
              <h1 className="font-editorial text-2xl sm:text-3xl font-semibold leading-tight text-balance">
                Un espacio para escribir despacio y conservar cada palabra.
              </h1>
              <p className="text-xs text-zinc-200 leading-relaxed">
                Tus borradores privados permanecen protegidos y aislados bajo tu cuenta, conservas el 100% de tus derechos de autor y cuentas con herramientas reales de privacidad y moderación.
              </p>
            </div>
          </div>

          {/* Auth Form Column */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {mode === 'register' ? 'Crea tu cuenta privada' : 'Accede a tu taller'}
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                  El registro es obligatorio para resguardar tu privacidad y tus obras.
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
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
                      ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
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
                  Estás sin conexión. Conéctate brevemente para registrar tu cuenta o iniciar sesión; después podrás trabajar sin internet.
                </span>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              {mode === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Nombre o seudónimo literario
                    </label>
                    <input
                      type="text"
                      required
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="Ej.: Clara Mendoza"
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Tramo de edad (protección de menores)
                    </label>
                    <select
                      value={ageBracket}
                      onChange={(e) => setAgeBracket(e.target.value as AgeBracket)}
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                    >
                      <option value="adult">18 años o más (Adulto)</option>
                      <option value="teen-16-17">16 a 17 años (Adolescente)</option>
                      <option value="minor-13-15">13 a 15 años (Menor protegido)</option>
                      <option value="under-13">Menor de 13 años (Máxima protección)</option>
                    </select>
                  </div>
                </div>
              )}

              {mode === 'register' && ageBracket !== 'adult' && (
                <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2 text-[11px] text-blue-900 dark:text-blue-200">
                  Protección especial activa (Leyes 26.061 y 26.904): tu perfil iniciará en modo privado, se bloquearán contenidos 18+ y se restringirán contactos no autorizados.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="autor@ejemplo.com"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3.5 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                />
              </div>

              <div className={mode === 'register' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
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
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3.5 py-2 pr-10 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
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
                  {mode === 'login' && (
                    <div className="text-right mt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowForgotPassword(true);
                          setRecoveryStep('email');
                          setRecoveryEmail(email);
                          setInputCode('');
                          setRecoveryNewPass('');
                          setRecoveryConfirmPass('');
                          setRecoveryError(null);
                          setRecoveryMsg(null);
                          setRecoveryPreviewCode(null);
                        }}
                        className="text-xs text-[#1E40AF] dark:text-blue-400 hover:underline font-medium"
                      >
                        ¿Olvidaste tu contraseña?
                      </button>
                    </div>
                  )}
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Confirmar contraseña
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3.5 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                    />
                  </div>
                )}
              </div>

              {mode === 'register' && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-400 text-[#1E40AF] focus:ring-[#1E40AF]"
                    />
                    <span className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Acepto expresamente los{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalDoc({section: 'legal', docId: 'terms'})}
                        className="text-[#1E40AF] dark:text-blue-400 underline font-medium"
                      >
                        Términos y condiciones de uso
                      </button>
                      , las{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalDoc({section: 'legal', docId: 'coexistence'})}
                        className="text-[#1E40AF] dark:text-blue-400 underline font-medium"
                      >
                        Normas de convivencia
                      </button>{' '}
                      y la{' '}
                      <button
                        type="button"
                        onClick={() =>
                          setLegalModalDoc({section: 'legal', docId: 'intellectual_property'})
                        }
                        className="text-[#1E40AF] dark:text-blue-400 underline font-medium"
                      >
                        Política de propiedad intelectual
                      </button>
                      .
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={privacyAccepted}
                      onChange={(e) => setPrivacyAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-400 text-[#1E40AF] focus:ring-[#1E40AF]"
                    />
                    <span className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      He leído y acepto la{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalDoc({section: 'legal', docId: 'privacy'})}
                        className="text-[#1E40AF] dark:text-blue-400 underline font-medium"
                      >
                        Política de privacidad y protección de datos (Ley 25.326)
                      </button>{' '}
                      y el aislamiento privado de mis borradores.
                    </span>
                  </label>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || googleLoading}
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

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#D6C8AF] dark:border-zinc-800" />
                <span className="mx-3 text-[11px] text-zinc-500 dark:text-zinc-400">o</span>
                <div className="flex-grow border-t border-[#D6C8AF] dark:border-zinc-800" />
              </div>

              <button
                type="button"
                disabled={submitting || googleLoading}
                onClick={() => void handleGoogleButtonClick()}
                className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-2.5 text-xs font-medium text-[#18181B] dark:text-zinc-100 bg-[#F2E9D8] dark:bg-zinc-950 border border-[#C9B99C] dark:border-zinc-700 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50 transition"
              >
                <GoogleLogoIcon className="w-4 h-4 shrink-0" />
                <span>
                  {googleLoading ? 'Conectando con Google...' : 'Continuar con Google'}
                </span>
              </button>
            </form>

            <div className="pt-3 border-t border-[#D6C8AF] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0" />
                Contraseña cifrada y bóveda local aislada por usuario.
              </span>
              <button
                type="button"
                onClick={() => setLegalModalDoc({section: 'help', docId: 'terms'})}
                className="text-[#1E40AF] dark:text-blue-400 hover:underline"
              >
                Centro de ayuda
              </button>
            </div>
          </div>
        </div>
      </main>

      {legalModalDoc && (
        <LegalCenterView
          initialSection={legalModalDoc.section}
          initialDocId={legalModalDoc.docId}
          onCloseModal={() => setLegalModalDoc(null)}
        />
      )}

      {showGooglePreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#FAF4E8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl text-[#18181B] dark:text-zinc-100 space-y-4">
            <div className="flex items-center justify-between border-b border-[#D6C8AF] dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <GoogleLogoIcon className="w-4 h-4" />
                <h3 className="font-editorial text-xl font-semibold">Continuar con Google</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGooglePreviewModal(false)}
                className="text-zinc-500 hover:text-[#18181B] dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Ingresa el correo de tu cuenta de Google para acceder o unificar tu perfil existente en ESCRITOSIA sin perder tus escritos privados.
            </p>

            <form onSubmit={(e) => void handleGooglePreviewSubmit(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Correo de Google
                </label>
                <input
                  type="email"
                  required
                  value={googlePreviewEmail}
                  onChange={(e) => setGooglePreviewEmail(e.target.value)}
                  placeholder="tu.nombre@gmail.com"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nombre visible (si es tu primer ingreso)
                </label>
                <input
                  type="text"
                  value={googlePreviewName}
                  onChange={(e) => setGooglePreviewName(e.target.value)}
                  placeholder="Tu nombre literario"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                />
              </div>

              {googlePreviewError && (
                <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">
                  {googlePreviewError}
                </p>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowGooglePreviewModal(false)}
                  className="flex-1 py-2 px-3 rounded-lg border border-[#C9B99C] dark:border-zinc-700 text-xs font-medium hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={googleLoading}
                  className="flex-1 py-2 px-3 rounded-lg bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50"
                >
                  {googleLoading ? 'Conectando...' : 'Continuar con Google'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showForgotPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#FAF4E8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl text-[#18181B] dark:text-zinc-100 space-y-4">
            <div className="flex items-center justify-between border-b border-[#D6C8AF] dark:border-zinc-800 pb-3">
              <h3 className="font-editorial text-xl font-semibold">
                ESCRITOSIA · Recuperación de contraseña
              </h3>
              <button
                type="button"
                onClick={() => setShowForgotPassword(false)}
                className="text-zinc-500 hover:text-[#18181B] dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </div>

            {recoveryStep === 'email' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setRecoveryError(null);
                  const emailTrim = recoveryEmail.trim().toLowerCase();
                  if (!emailTrim || !emailTrim.includes('@')) {
                    setRecoveryError('Ingresa un correo electrónico válido.');
                    return;
                  }
                  setRecoverySubmitting(true);
                  try {
                    const result = await requestPasswordReset(emailTrim);
                    setRecoveryMsg(result.message);
                    setRecoveryPreviewCode(result.previewCode ?? null);
                    if (result.mode === 'server' && isSupabaseConfigured() && !result.previewCode) {
                      // Supabase sends a recovery link directly to the user's email
                      return;
                    }
                    setRecoveryStep('code');
                  } catch (err) {
                    setRecoveryError(
                      err instanceof Error
                        ? err.message
                        : 'No se pudo enviar el código de verificación.'
                    );
                  } finally {
                    setRecoverySubmitting(false);
                  }
                }}
                className="space-y-3"
              >
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Introduce el correo electrónico asociado a tu cuenta de ESCRITOSIA. Te enviaremos un enlace o código de verificación para restablecer tu contraseña.
                </p>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Correo electrónico
                  </label>
                  <input
                    type="email"
                    required
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="autor@ejemplo.com"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                  />
                </div>
                {recoveryMsg && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    {recoveryMsg}
                  </p>
                )}
                {recoveryError && (
                  <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">
                    {recoveryError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={recoverySubmitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 transition"
                >
                  {recoverySubmitting ? 'Enviando solicitud...' : 'Enviar recuperación'}
                </button>
              </form>
            )}

            {recoveryStep === 'code' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setRecoveryError(null);
                  if (inputCode.trim().length < 6) {
                    setRecoveryError('Ingresa el código de 6 dígitos.');
                    return;
                  }
                  if (recoveryNewPass.length < 8) {
                    setRecoveryError('La nueva contraseña debe tener al menos 8 caracteres.');
                    return;
                  }
                  if (recoveryNewPass !== recoveryConfirmPass) {
                    setRecoveryError('Las contraseñas no coinciden.');
                    return;
                  }
                  setRecoverySubmitting(true);
                  try {
                    const res = await confirmPasswordReset({
                      email: recoveryEmail.trim().toLowerCase(),
                      code: inputCode.trim(),
                      newPassword: recoveryNewPass,
                    });
                    setRecoveryMsg(res.message);
                    setRecoveryStep('success');
                  } catch (err) {
                    setRecoveryError(
                      err instanceof Error ? err.message : 'No se pudo restablecer la contraseña.'
                    );
                  } finally {
                    setRecoverySubmitting(false);
                  }
                }}
                className="space-y-3"
              >
                {recoveryMsg && (
                  <div className="rounded-lg bg-[#F2E9D8] dark:bg-zinc-950 border border-[#C9B99C] dark:border-zinc-700 p-3 text-xs space-y-1">
                    <p className="font-semibold text-[#18181B] dark:text-zinc-100">
                      ESCRITOSIA — Verificación de cuenta
                    </p>
                    <p className="text-zinc-600 dark:text-zinc-300">{recoveryMsg}</p>
                    {recoveryPreviewCode && (
                      <p className="font-mono text-sm font-semibold text-[#1E40AF] dark:text-blue-400 pt-1">
                        Código local de verificación: {recoveryPreviewCode}
                      </p>
                    )}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Código de verificación (6 dígitos)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={inputCode}
                    onChange={(e) => setInputCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-center tracking-widest font-mono text-lg text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nueva contraseña (mínimo 8 caracteres)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={recoveryNewPass}
                    onChange={(e) => setRecoveryNewPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Confirmar nueva contraseña
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={recoveryConfirmPass}
                    onChange={(e) => setRecoveryConfirmPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                  />
                </div>
                {recoveryError && (
                  <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">
                    {recoveryError}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={recoverySubmitting}
                    onClick={async () => {
                      setRecoveryError(null);
                      setRecoverySubmitting(true);
                      try {
                        const result = await requestPasswordReset(recoveryEmail.trim().toLowerCase());
                        setRecoveryMsg(result.message);
                        setRecoveryPreviewCode(result.previewCode ?? null);
                      } catch (err) {
                        setRecoveryError(
                          err instanceof Error ? err.message : 'No se pudo reenviar el código.'
                        );
                      } finally {
                        setRecoverySubmitting(false);
                      }
                    }}
                    className="flex-1 py-2 px-3 rounded-lg border border-[#C9B99C] dark:border-zinc-700 text-xs font-medium hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                  >
                    Reenviar código
                  </button>
                  <button
                    type="submit"
                    disabled={recoverySubmitting}
                    className="flex-1 py-2 px-3 rounded-lg bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 transition"
                  >
                    {recoverySubmitting ? 'Guardando...' : 'Actualizar contraseña'}
                  </button>
                </div>
              </form>
            )}

            {recoveryStep === 'success' && (
              <div className="space-y-4 text-center py-2">
                <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-center mx-auto font-bold text-lg">
                  ✓
                </div>
                <h4 className="font-editorial text-lg font-semibold">
                  ¡Contraseña restablecida con éxito!
                </h4>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {recoveryMsg ||
                    'Ya puedes iniciar sesión en tu taller privado de ESCRITOSIA utilizando tu nueva contraseña.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotPassword(false);
                    setRecoveryStep('email');
                    setMode('login');
                    setEmail(recoveryEmail);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] text-white text-xs font-medium hover:opacity-90 transition"
                >
                  Volver al inicio de sesión
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
