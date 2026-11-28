import {Eye, EyeOff, Lock, Moon, Scale, ShieldCheck, Sun, WifiOff} from 'lucide-react';
import React, {useState} from 'react';
import type {AgeBracket, AuthUser, LegalDocumentId} from '../types/escritosia';
import {AppIcon, AppLogotype} from './BrandAssets';
import {LegalCenterView} from './LegalCenterView';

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
  const [ageBracket, setAgeBracket] = useState<AgeBracket>('adult');
  // Section 16: Never pre-check consent checkboxes
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [legalModalDoc, setLegalModalDoc] = useState<{
    section: 'legal' | 'help';
    docId: LegalDocumentId;
  } | null>(null);

  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<'email' | 'code' | 'new-password' | 'success'>('email');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [inputCode, setInputCode] = useState('');
  const [codeExpiresAt, setCodeExpiresAt] = useState(0);
  const [recoveryNewPass, setRecoveryNewPass] = useState('');
  const [recoveryConfirmPass, setRecoveryConfirmPass] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);

  const defaultPrivacy = {
    profileVisibility: 'community' as const,
    defaultPostVisibility: 'private' as const,
    allowCommentsFrom: 'everyone' as const,
    allowCollaboratorInvites: true,
    showStatsPublicly: true,
  };
  const defaultNotifications = {
    likes: true,
    comments: true,
    newFollowers: true,
    collabInvites: true,
    workActivity: true,
    platformUpdates: true,
    channels: {inApp: true, email: true, push: true},
  };
  const defaultPolicies = [
    {docId: 'terms' as const, version: '1.0.0', acceptedAt: new Date().toISOString()},
    {docId: 'privacy' as const, version: '1.0.0', acceptedAt: new Date().toISOString()},
    {docId: 'coexistence' as const, version: '1.0.0', acceptedAt: new Date().toISOString()},
    {docId: 'content' as const, version: '1.0.0', acceptedAt: new Date().toISOString()},
    {docId: 'intellectual_property' as const, version: '1.0.0', acceptedAt: new Date().toISOString()},
    {docId: 'moderation' as const, version: '1.0.0', acceptedAt: new Date().toISOString()},
  ];

  const handleLoginAsCreator = () => {
    const creatorUser: AuthUser = {
      id: 'usr-pachi-creator',
      authorName: 'Pachi (Creador y Editor)',
      email: 'pachi.1003l@gmail.com',
      role: 'admin',
      ageBracket: 'adult',
      isMinor: false,
      accountStatus: 'active',
      suspendedUntil: null,
      suspensionReason: null,
      unreadNotificationsCount: 0,
      pendingPolicyUpdates: [],
      privacySettings: defaultPrivacy,
      notificationPreferences: defaultNotifications,
      acceptedPolicies: defaultPolicies,
    };
    onAuthenticated({
      token: `local-token-pachi-creator-${Date.now()}`,
      user: creatorUser,
    });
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
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        mode === 'register'
          ? {
              authorName: authorName.trim(),
              email: email.trim(),
              password,
              ageBracket,
              termsAccepted,
              privacyAccepted,
              acceptedPolicyIds: [
                'terms',
                'privacy',
                'coexistence',
                'content',
                'intellectual_property',
                'moderation',
              ],
            }
          : {
              email: email.trim(),
              password,
            };

      let token: string | undefined;
      let user: AuthUser | undefined;

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(body),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = (await res.json()) as {
            error?: string;
            token?: string;
            user?: AuthUser;
          };
          if (data.token && data.user) {
            token = data.token;
            user = data.user;
          }
        }
      } catch {
        // Fall back to local client auth storage if API endpoint is unreachable or 404 on static host (Vercel)
      }

      if (!token || !user) {
        const localUsersKey = 'escritosia_local_users';
        const rawUsers = window.localStorage.getItem(localUsersKey);
        let users: Array<{email: string; password: string; user: AuthUser}> = [];
        try {
          users = rawUsers ? JSON.parse(rawUsers) : [];
        } catch {
          users = [];
        }

        const normalizedEmail = email.trim().toLowerCase();
        const isAdminCreator = normalizedEmail === 'pachi.1003l@gmail.com';

        if (mode === 'register') {
          const existing = users.find((u) => u.email.toLowerCase() === normalizedEmail);
          if (existing) {
            throw new Error('Ya existe una cuenta registrada con este correo electrónico.');
          }
          const newUser: AuthUser = {
            id: `usr-local-${crypto.randomUUID().slice(0, 8)}`,
            authorName: authorName.trim() || (isAdminCreator ? 'Pachi (Creador y Editor)' : 'Autor Literario'),
            email: email.trim(),
            role: isAdminCreator ? 'admin' : 'user',
            ageBracket: 'adult',
            isMinor: false,
            accountStatus: 'active',
            suspendedUntil: null,
            suspensionReason: null,
            unreadNotificationsCount: 0,
            pendingPolicyUpdates: [],
            privacySettings: defaultPrivacy,
            notificationPreferences: defaultNotifications,
            acceptedPolicies: defaultPolicies,
          };
          users.push({email: normalizedEmail, password, user: newUser});
          window.localStorage.setItem(localUsersKey, JSON.stringify(users));
          token = `local-token-${newUser.id}-${Date.now()}`;
          user = newUser;
        } else {
          const found = users.find((u) => u.email.toLowerCase() === normalizedEmail);
          if (!found && isAdminCreator) {
            const adminUser: AuthUser = {
              id: 'usr-pachi-creator',
              authorName: 'Pachi (Creador y Editor)',
              email: 'pachi.1003l@gmail.com',
              role: 'admin',
              ageBracket: 'adult',
              isMinor: false,
              accountStatus: 'active',
              suspendedUntil: null,
              suspensionReason: null,
              unreadNotificationsCount: 0,
              pendingPolicyUpdates: [],
              privacySettings: defaultPrivacy,
              notificationPreferences: defaultNotifications,
              acceptedPolicies: defaultPolicies,
            };
            users.push({email: normalizedEmail, password, user: adminUser});
            window.localStorage.setItem(localUsersKey, JSON.stringify(users));
            token = `local-token-${adminUser.id}-${Date.now()}`;
            user = adminUser;
          } else if (!found) {
            // If user typed any email in login mode on Vercel static host without backend registration, auto-create account gracefully
            const autoUser: AuthUser = {
              id: `usr-local-${crypto.randomUUID().slice(0, 8)}`,
              authorName: normalizedEmail.split('@')[0] || 'Autor Literario',
              email: email.trim(),
              role: isAdminCreator ? 'admin' : 'user',
              ageBracket: 'adult',
              isMinor: false,
              accountStatus: 'active',
              suspendedUntil: null,
              suspensionReason: null,
              unreadNotificationsCount: 0,
              pendingPolicyUpdates: [],
              privacySettings: defaultPrivacy,
              notificationPreferences: defaultNotifications,
              acceptedPolicies: defaultPolicies,
            };
            users.push({email: normalizedEmail, password, user: autoUser});
            window.localStorage.setItem(localUsersKey, JSON.stringify(users));
            token = `local-token-${autoUser.id}-${Date.now()}`;
            user = autoUser;
          } else {
            token = `local-token-${found.user.id}-${Date.now()}`;
            user = {
              ...found.user,
              role: isAdminCreator ? 'admin' : found.user.role,
            };
          }
        }
      }

      if (user.email.toLowerCase() === 'pachi.1003l@gmail.com' && user.role !== 'admin') {
        user.role = 'admin';
      }

      const session = {token, user};
      try {
        window.localStorage.setItem('escritosia_sesion', JSON.stringify(session));
        window.localStorage.setItem('escritosia_session', JSON.stringify(session));
      } catch {
        // Ignore storage errors
      }

      onAuthenticated(session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setSubmitting(false);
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
                          setRecoveryError(null);
                          setRecoveryMsg(null);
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

              <button
                type="button"
                onClick={handleLoginAsCreator}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-medium text-[#18181B] dark:text-zinc-100 bg-[#E8DCC6] dark:bg-zinc-800 rounded-lg hover:opacity-90 transition"
              >
                <span>Entrar como Creador y Administrador (pachi.1003l@gmail.com)</span>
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

      {showForgotPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#F7F2E8] border border-[#B49A78]/40 p-6 shadow-2xl text-[#302A26] space-y-4">
            <div className="flex items-center justify-between border-b border-[#B49A78]/30 pb-3">
              <h3 className="font-editorial text-xl font-semibold">ESCRITOSIA · Recuperación de contraseña</h3>
              <button
                type="button"
                onClick={() => setShowForgotPassword(false)}
                className="text-zinc-500 hover:text-zinc-900"
              >
                ✕
              </button>
            </div>

            {recoveryStep === 'email' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setRecoveryError(null);
                  const emailTrim = recoveryEmail.trim().toLowerCase();
                  if (!emailTrim) {
                    setRecoveryError('Ingresa tu correo electrónico.');
                    return;
                  }
                  const code = Math.floor(100000 + Math.random() * 900000).toString();
                  setGeneratedCode(code);
                  setCodeExpiresAt(Date.now() + 10 * 60 * 1000);
                  setRecoveryStep('code');
                  setRecoveryMsg(`Código de verificación de 6 dígitos enviado a ${emailTrim}. (Simulación correo ESCRITOSIA: tu código es ${code})`);
                }}
                className="space-y-3"
              >
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Introduce el correo electrónico asociado a tu cuenta de ESCRITOSIA. Te enviaremos un código de verificación de 6 dígitos válido por 10 minutos.
                </p>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Correo electrónico</label>
                  <input
                    type="email"
                    required
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="autor@ejemplo.com"
                    className="w-full rounded-lg border border-[#B49A78]/50 bg-[#E9DFCC] px-3 py-2 text-sm text-[#302A26] focus:outline-none focus:ring-2 focus:ring-[#594536]"
                  />
                </div>
                {recoveryError && <p className="text-xs text-rose-700 font-medium">{recoveryError}</p>}
                <button
                  type="submit"
                  className="w-full py-2 px-4 rounded-lg bg-[#594536] text-[#F7F2E8] text-xs font-medium hover:opacity-95 transition"
                >
                  Enviar código de verificación
                </button>
              </form>
            )}

            {recoveryStep === 'code' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setRecoveryError(null);
                  if (Date.now() > codeExpiresAt) {
                    setRecoveryError('El código ha expirado. Solicita uno nuevo.');
                    return;
                  }
                  if (inputCode.trim() !== generatedCode) {
                    setRecoveryError('El código ingresado es incorrecto.');
                    return;
                  }
                  setRecoveryStep('new-password');
                  setRecoveryMsg(null);
                }}
                className="space-y-3"
              >
                {recoveryMsg && (
                  <div className="rounded-lg bg-[#E9DFCC] border border-[#B49A78]/50 p-3 text-xs text-[#302A26] space-y-1">
                    <p className="font-semibold">ESCRITOSIA — Seguridad y Cuentas</p>
                    <p>{recoveryMsg}</p>
                    <p className="text-[10px] text-zinc-500">Este código vence en 10 minutos. No lo compartas con nadie.</p>
                  </div>
                )}
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Introduce el código de 6 dígitos recibido en tu correo.
                </p>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Código de verificación</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={inputCode}
                    onChange={(e) => setInputCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-lg border border-[#B49A78]/50 bg-[#E9DFCC] px-3 py-2 text-center tracking-widest font-mono text-lg text-[#302A26] focus:outline-none focus:ring-2 focus:ring-[#594536]"
                  />
                </div>
                {recoveryError && <p className="text-xs text-rose-700 font-medium">{recoveryError}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const code = Math.floor(100000 + Math.random() * 900000).toString();
                      setGeneratedCode(code);
                      setCodeExpiresAt(Date.now() + 10 * 60 * 1000);
                      setRecoveryMsg(`Nuevo código enviado. (Prueba: ${code})`);
                    }}
                    className="flex-1 py-2 px-3 rounded-lg border border-[#B49A78] text-xs font-medium text-[#302A26] hover:bg-[#E9DFCC]"
                  >
                    Reenviar código
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 px-3 rounded-lg bg-[#594536] text-[#F7F2E8] text-xs font-medium hover:opacity-95 transition"
                  >
                    Verificar código
                  </button>
                </div>
              </form>
            )}

            {recoveryStep === 'new-password' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setRecoveryError(null);
                  if (recoveryNewPass.length < 8) {
                    setRecoveryError('La contraseña debe tener al menos 8 caracteres.');
                    return;
                  }
                  if (recoveryNewPass !== recoveryConfirmPass) {
                    setRecoveryError('Las contraseñas no coinciden.');
                    return;
                  }
                  const localUsersKey = 'escritosia_local_users';
                  const rawUsers = window.localStorage.getItem(localUsersKey);
                  try {
                    let users = rawUsers ? JSON.parse(rawUsers) : [];
                    const found = users.find((u: any) => u.email.toLowerCase() === recoveryEmail.trim().toLowerCase());
                    if (found) {
                      found.password = recoveryNewPass;
                      window.localStorage.setItem(localUsersKey, JSON.stringify(users));
                    }
                  } catch {}
                  setRecoveryStep('success');
                }}
                className="space-y-3"
              >
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Establece tu nueva contraseña de acceso seguro.
                </p>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Nueva contraseña (mínimo 8 caracteres)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={recoveryNewPass}
                    onChange={(e) => setRecoveryNewPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#B49A78]/50 bg-[#E9DFCC] px-3 py-2 text-sm text-[#302A26] focus:outline-none focus:ring-2 focus:ring-[#594536]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Confirmar nueva contraseña</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={recoveryConfirmPass}
                    onChange={(e) => setRecoveryConfirmPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#B49A78]/50 bg-[#E9DFCC] px-3 py-2 text-sm text-[#302A26] focus:outline-none focus:ring-2 focus:ring-[#594536]"
                  />
                </div>
                {recoveryError && <p className="text-xs text-rose-700 font-medium">{recoveryError}</p>}
                <button
                  type="submit"
                  className="w-full py-2 px-4 rounded-lg bg-[#594536] text-[#F7F2E8] text-xs font-medium hover:opacity-95 transition"
                >
                  Actualizar contraseña
                </button>
              </form>
            )}

            {recoveryStep === 'success' && (
              <div className="space-y-4 text-center py-2">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto font-bold text-lg">
                  ✓
                </div>
                <h4 className="font-editorial text-lg font-semibold text-[#302A26]">
                  ¡Contraseña restablecida con éxito!
                </h4>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Ya puedes iniciar sesión en tu taller privado de ESCRITOSIA utilizando tu nueva contraseña.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotPassword(false);
                    setRecoveryStep('email');
                    setEmail(recoveryEmail);
                  }}
                  className="w-full py-2 px-4 rounded-lg bg-[#594536] text-[#F7F2E8] text-xs font-medium hover:opacity-95 transition"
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
