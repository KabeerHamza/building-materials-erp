/** A Font Awesome 4 icon. It is an <em>, so that the styles for <i> and <span> in the page never reach it. */
export const Icon = ({ name, size, className = '' }) => <em className={`fa fa-${name} ${className}`.trim()} style={size && { fontSize: size }} aria-hidden="true" />;

/** One icon for each section of the menu. */
export const MENU_ICONS = {
  Settings: 'cogs', Staff: 'user', Customer: 'users', Payment: 'money', Inventory: 'table', Sales: 'windows',
  Report: 'cog', Expenditure: 'eye', Audit: 'windows', Partner: 'cogs', 'My Invoice': 'user', Estimate: 'money',
};
