import type { Metadata } from 'next'
import Script from 'next/script'
import { Suspense } from 'react'
import localFont from 'next/font/local'

import './globals.css'
import { KatiFooter } from '@/components/marketplace/KatiFooter'
import { KatiHeader } from '@/components/marketplace/KatiHeader'
import { CartDrawer } from '@/components/layout/CartDrawer'
import { Reveal } from '@/components/ui/Reveal'
import { NavigationProgress } from '@/components/ui/NavigationProgress'
import { ScrollOnQuery } from '@/components/ui/ScrollOnQuery'
import { AccountProvider } from '@/lib/account'
import { CartProvider } from '@/lib/cart'
import { SessionProvider } from '@/lib/session'
import { KatiAssistantLazy } from '@/components/assistant/KatiAssistantLazy'
import { EmailVerificationBanner } from '@/components/account/EmailVerificationBanner'
import { LanguageProvider } from '@/lib/language'
import { MetaPixel } from '@/components/analytics/MetaPixel'

const inter = localFont({ src: './fonts/inter-latin.woff2', weight: '100 900', variable: '--font-inter', display: 'swap' })
const roboto = localFont({ src: './fonts/roboto-latin.woff2', weight: '100 900', variable: '--font-roboto', display: 'swap' })

export const metadata: Metadata = {
  title: {
    default: 'KatiMarket — vos boutiques locales au même endroit',
    template: '%s · KatiMarket',
  },
  description:
    'La marketplace camerounaise qui réunit des boutiques locales vérifiées, avec paiement sécurisé et livraison à Douala et Yaoundé.',
}

/**
 * SOIXANTE SECONDES AU PLUS POUR TOUTE PAGE STATIQUE, QUOI QUE RENDENT SES LECTURES.
 *
 * Une page qui ne lit le backend qu'a travers cet habillage herite de ce que
 * l'habillage a eu le temps d'annoncer, et l'habillage se replie en silence.
 * Constate : un build sans backend a fige /devis, /hors-ligne et
 * /compte/commandes sans rayons et sans expiration. Ces trois pages sont
 * desormais rendues a chaque requete (`connection()`), parce qu'une
 * regeneration faite PENDANT une panne etait elle aussi gardee comme valide. Il
 * reste la page 404, et toute page statique a venir : borner ici la route
 * entiere fait qu'une page abimee se refait dans la minute qui suit le retour du
 * backend. Le chiffre est ecrit en toutes lettres parce que Next doit pouvoir le
 * lire sans executer le module ; c'est celui des lectures du catalogue
 * (`FRAICHEUR_S`).
 */
export const revalidate = 60

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /* LES DEUX LECTURES TOLERANTES, ET PAS LES STRICTES. `error.tsx` n'enveloppe
     pas ce layout : une lecture qui leverait ici remplacerait le site entier
     par la page d'erreur globale, sans en-tete ni pied de page. Le compteur se
     tait et la liste des comptoirs est vide ; la page, elle, dit la panne. La
     memoire de `cache` fait que l'en-tete et le pied de page relisent les memes
     reponses sans second appel. */
  return (
    <html lang="fr" className={`${inter.variable} ${roboto.variable}`}>
      <head>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=AW-18638337257"
          strategy="beforeInteractive"
        />
        <Script id="google-analytics" strategy="beforeInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-VRKCEPMT7C');
gtag('config', 'AW-18638337257');`}
        </Script>
      </head>
      {/* `data-habillage` dit si le menu des rayons a pu etre lu. Le travailleur
          de service le lit avant de garder /hors-ligne : une copie sans rayons,
          prise pendant une panne, resterait sur le telephone du client. */}
      <body data-habillage="marketplace">
        <MetaPixel />
        {/* Both providers wrap the document rather than a subtree: the masthead
            reads them, the drawer and the dialog render at the root, and the
            controls that fill them are inside the page. Nothing below is a
            client component because of this; the providers are, and they render
            their children through.

            The account wraps the basket because the account names whoever the
            basket belongs to, and because its dialog is the one surface allowed
            to cover the drawer. The reference count and the counters are read
            here rather than inside the dialog: `lib/catalogue-en-direct` is
            `server-only`, so a client component cannot ask it anything. */}
        {/* LA SESSION ENVELOPPE LA FICHE, ET PAS L INVERSE. La fiche du comptoir
            existe sans compte et doit continuer a fonctionner pour qui ne se
            connectera jamais; la session vient s ajouter. */}
        <LanguageProvider>
        <SessionProvider>
        <AccountProvider pointsVente={[]}>
          <CartProvider>
            <KatiHeader />
            <EmailVerificationBanner />
            {/* L'ESPACE AVANT LE PIED DE PAGE APPARTIENT A LA DERNIERE SECTION DE
            CHAQUE PAGE, PAS A `main`. Pose ici, il s'ajoutait sous tout, y
            compris sous une bande pleine largeur qui porte deja son fond et son
            rembourrage : la bande des comptoirs de l'accueil flottait sur du
            blanc au lieu de rejoindre le pied de page. Chaque page donne donc
            `pb-band` a sa derniere section, et une bande de couleur n'en prend
            pas. Une page ajoutee demain doit y penser. */}
        <main>{children}</main>
            <KatiFooter />
            <CartDrawer />
          </CartProvider>
        </AccountProvider>
        {/* L'ASSISTANT LIT LA SESSION, DONC IL VIT DEDANS. Un client connecté
            confie sa question à l'équipe sans laisser de coordonnées : son
            compte les porte déjà. Hors du fournisseur, `useSession()` lève. */}
        <KatiAssistantLazy />
        </SessionProvider>
        </LanguageProvider>
        <Reveal />
        {/* `useSearchParams` opts its whole subtree into client rendering unless
            it is wrapped, and this component renders nothing, so the boundary
            costs nothing and keeps the rest of the document static. */}
        <Suspense fallback={null}>
          <NavigationProgress />
          <ScrollOnQuery />
        </Suspense>
      </body>
    </html>
  )
}
