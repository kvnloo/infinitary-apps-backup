# The phone files' budget

`tests/phone-files.test.ts` is an integration file:
it runs real git in this project and in throwaway projects whose stand-in generators write phone files,
and compares two versions through a scratch checkout.
The runtime cases start the installed Electron as Node in those throwaway projects and use the default 5 s budget.
The budget is 60 s on each comparison case and on the failing generator's.
