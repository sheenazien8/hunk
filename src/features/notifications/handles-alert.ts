export function handlesAlert(alertProject: string, tabProject: string, openProjects: string[], isListener: boolean): boolean {
  return alertProject === tabProject || (isListener && !openProjects.includes(alertProject))
}
