import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import FallaLogo from "./FallaLogo";
import { useLanguage } from "../../context/LanguageContext";

const DISMISS_KEY = "naba_pwa_install_dismissed_at";
const DISMISS_DAYS = 7;

const InstallPWAPopup = () => {
	const [deferredPrompt, setDeferredPrompt] = useState(null);
	const [showPopup, setShowPopup] = useState(false);
	const [isIOS, setIsIOS] = useState(false);
	const { t, isRTL } = useLanguage();

	useEffect(() => {
		// Skip if already running as installed PWA
		const isStandalone =
			window.matchMedia("(display-mode: fullscreen)").matches ||
			window.matchMedia("(display-mode: standalone)").matches ||
			window.navigator.standalone === true;

		if (isStandalone) return;

		// Skip if user dismissed recently
		const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
		if (dismissedAt && Date.now() - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000) {
			return;
		}

		const ua = window.navigator.userAgent;
		const iosDevice = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
		const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);

		let iosTimer;
		if (iosDevice && isSafari) {
			setIsIOS(true);
			iosTimer = setTimeout(() => setShowPopup(true), 2500);
		}

		const handleBeforeInstallPrompt = (e) => {
			e.preventDefault();
			setDeferredPrompt(e);
			setTimeout(() => setShowPopup(true), 2000);
		};

		const handleAppInstalled = () => {
			setShowPopup(false);
			setDeferredPrompt(null);
		};

		window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
		window.addEventListener("appinstalled", handleAppInstalled);

		return () => {
			if (iosTimer) clearTimeout(iosTimer);
			window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
			window.removeEventListener("appinstalled", handleAppInstalled);
		};
	}, []);

	const handleDismiss = () => {
		localStorage.setItem(DISMISS_KEY, String(Date.now()));
		setShowPopup(false);
	};

	const handleInstallClick = async () => {
		if (!deferredPrompt) return;
		deferredPrompt.prompt();
		const { outcome } = await deferredPrompt.userChoice;
		if (outcome === "accepted") {
			setShowPopup(false);
		}
		setDeferredPrompt(null);
	};

	if (!showPopup || (!deferredPrompt && !isIOS)) return null;

	return (
		<div
			className={`fixed bottom-20 lg:bottom-6 z-40 left-4 right-4 sm:w-[360px] ${
				isRTL ? "sm:right-auto sm:left-6" : "sm:left-auto sm:right-6"
			}`}
		>
			<div className='rounded-3xl p-4 bg-base-100/95 dark:bg-[#111622]/95 backdrop-blur-xl border border-black/10 dark:border-white/10 shadow-2xl transition-all duration-200'>
				<div className='flex items-start gap-3'>
					<FallaLogo className='w-11 h-11 shrink-0' showText={false} />

					<div className='flex-1 min-w-0 text-start'>
						<div className='flex items-center justify-between gap-2'>
							<h3 className='font-bold text-sm text-slate-900 dark:text-white truncate'>
								{t("installAppTitle")}
							</h3>
							<button
								type='button'
								onClick={handleDismiss}
								className='p-1 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition shrink-0'
								aria-label='Close'
							>
								<X className='w-4 h-4' />
							</button>
						</div>

						<p className='text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed'>
							{isIOS ? t("installIosGuide") : t("installAppDesc")}
						</p>

						<div className='flex items-center gap-2 mt-3'>
							{isIOS ? (
								<div className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-xs font-semibold'>
									<Share className='w-3.5 h-3.5' />
									<span>Safari → Add to Home Screen</span>
								</div>
							) : (
								<button
									type='button'
									onClick={handleInstallClick}
									className='gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5'
								>
									<Download className='w-3.5 h-3.5' />
									<span>{t("installAppButton")}</span>
								</button>
							)}

							<button
								type='button'
								onClick={handleDismiss}
								className='px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/5 transition'
							>
								{t("installLater")}
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

export default InstallPWAPopup;