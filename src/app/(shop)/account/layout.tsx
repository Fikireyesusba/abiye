/** Customer account screens (sign-in, orders, wallet, settings…): the same soft app background as the Business and courier apps. */
export default function AccountLayout({ children }: LayoutProps<"/account">) {
  return <div className="app-surface flex flex-1 flex-col">{children}</div>;
}
