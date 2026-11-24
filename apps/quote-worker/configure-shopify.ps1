$ErrorActionPreference = 'Stop'
$configPath = Join-Path $PSScriptRoot 'wrangler.jsonc'
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$shop = $config.vars.SHOPIFY_SHOP
if ($shop -notmatch '^[a-z0-9][a-z0-9-]*\.myshopify\.com$') { throw 'Dominio Shopify invalido.' }
$clientId = Read-Host 'Pega el ID de cliente de la app'
$secureSecret = Read-Host 'Pega el NUEVO secreto de cliente (no se mostrara)' -AsSecureString
$secretPointer = [IntPtr]::Zero
$secret = $null
$auth = $null
try {
    $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureSecret)
    $secret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
    $auth = Invoke-RestMethod -Method Post -Uri "https://$shop/admin/oauth/access_token" -ContentType 'application/x-www-form-urlencoded' -Body @{
        grant_type = 'client_credentials'
        client_id = $clientId.Trim()
        client_secret = $secret.Trim()
    } -TimeoutSec 20
    if (-not $auth.access_token) { throw 'No token' }
    $query = 'query { shop { myshopifyDomain } publications(first: 100) { nodes { id name } pageInfo { hasNextPage } } }'
    $result = Invoke-RestMethod -Method Post -Uri "https://$shop/admin/api/2026-10/graphql.json" -Headers @{
        'X-Shopify-Access-Token' = $auth.access_token
    } -ContentType 'application/json' -Body (@{ query = $query } | ConvertTo-Json) -TimeoutSec 20
    if ($result.errors -or -not $result.data.publications.nodes -or $result.data.publications.pageInfo.hasNextPage) { throw 'No publications' }
    $publications = @($result.data.publications.nodes)
    Write-Host ''
    for ($i = 0; $i -lt $publications.Count; $i++) {
        Write-Host ("{0}. {1} ({2})" -f ($i + 1), $publications[$i].name, $publications[$i].id)
    }
    $choice = Read-Host 'Escribi el numero de Online Store / Tienda online'
    $number = 0
    if (-not [int]::TryParse($choice, [ref]$number) -or $number -lt 1 -or $number -gt $publications.Count) { throw 'Invalid selection' }
    $selected = $publications[$number - 1]
    if ($selected.id -notmatch '^gid://shopify/Publication/\d+$' -or $result.data.shop.myshopifyDomain -notmatch '^[a-z0-9][a-z0-9-]*\.myshopify\.com$') { throw 'Invalid response' }
    $config.vars.SHOPIFY_SHOP = $result.data.shop.myshopifyDomain
    $config.vars.SHOPIFY_PUBLICATION_ID = $selected.id
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json -Depth 20) + [Environment]::NewLine, $utf8)
    Write-Host ("Configurado: {0} | {1} | {2}" -f $config.vars.SHOPIFY_SHOP, $selected.name, $selected.id)
    Write-Host 'Los envios siguen deshabilitados. No se guardaron credenciales ni se crearon pedidos.'
} catch {
    Write-Host 'No se pudo completar. Verifica ID, secreto, instalacion y permiso read_publications. No compartas el secreto.'
    exit 1
} finally {
    if ($secretPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer) }
    $secret = $null
    $auth = $null
    $secureSecret = $null
}
